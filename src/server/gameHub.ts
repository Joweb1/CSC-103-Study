import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { gameRooms } from '../db/schema.ts';
import {
  appendQuestionBatch,
  expireHostDisconnect,
  markParticipantConnection,
  needsBatchReplenishment,
  projectStateForParticipant,
  type AuthoritativeGameState,
} from '../engine/gameRules.ts';
import { selectMixedQuestions } from './questionBankService.ts';

interface SocketClientMeta {
  ws: WebSocket;
  channelType: 'room' | 'cbt';
  code: string;
  participantKey: string | null;
  isAlive: boolean;
}

type FinishRoomHandler = (
  room: typeof gameRooms.$inferSelect,
  state: AuthoritativeGameState
) => Promise<void>;

const DISCONNECT_GRACE_MS = 1000;

function toRoomMeta(room: typeof gameRooms.$inferSelect): Record<string, unknown> {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    visibility: room.visibility,
    hostUserId: room.hostUserId,
    hostDisplayName: room.hostDisplayName,
    topicIds: room.topicIdsJson ?? [],
    questionMode: room.questionMode,
    targetQuestionCount: room.targetQuestionCount,
    maxParticipants: room.maxParticipants,
    status: room.status,
    hasPin: Boolean(room.accessPinHash),
    createdAt: room.createdAt,
  };
}

class RealTimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<SocketClientMeta>();
  private roomLocks = new Map<string, Promise<void>>();
  private disconnectGraceTimers = new Map<string, NodeJS.Timeout>();
  private hostExpiryTimers = new Map<string, NodeJS.Timeout>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private onRoomFinished: FinishRoomHandler | null = null;

  registerFinishHandler(handler: FinishRoomHandler) {
    this.onRoomFinished = handler;
  }

  private safeSend(ws: WebSocket, payload: string) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(payload);
    } catch {
      // Ignore send errors on closing mobile sockets
    }
  }

  shutdown() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients) {
      try {
        client.ws.close(1001, 'Server restarting');
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (request, socket, head) => {
      socket.on('error', () => {
        // Prevent uncaught socket errors during abrupt mobile disconnects
      });
      try {
        const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
        if (url.pathname === '/ws' && this.wss) {
          this.wss.handleUpgrade(request, socket, head, (ws) => {
            this.wss!.emit('connection', ws, request);
          });
        }
      } catch {
        // Ignore malformed upgrade URLs and let other handlers proceed
      }
    });

    // Periodic ping/pong heartbeat keeps Render/Cloudflare proxy connections alive and cleans dead sockets
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.isAlive) {
          this.clients.delete(client);
          try {
            client.ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
    }, 30_000);
    this.heartbeatTimer.unref();

    this.wss.on('connection', (ws) => {
      const meta: SocketClientMeta = {
        ws,
        channelType: 'room',
        code: '',
        participantKey: null,
        isAlive: true,
      };
      this.clients.add(meta);

      ws.on('pong', () => {
        meta.isAlive = true;
      });

      ws.on('error', () => {
        // Prevent unhandled WebSocket errors from crashing the server process
        this.clients.delete(meta);
      });

      ws.on('message', (raw) => {
        meta.isAlive = true;
        try {
          const msg = JSON.parse(String(raw)) as {
            type?: string;
            channelType?: 'room' | 'cbt';
            code?: string;
            participantKey?: string | null;
          };
          if (msg.type === 'subscribe' && msg.code) {
            meta.channelType = msg.channelType === 'cbt' ? 'cbt' : 'room';
            meta.code = msg.code.trim().toUpperCase();
            meta.participantKey = msg.participantKey ? String(msg.participantKey) : null;
            this.safeSend(ws, JSON.stringify({ type: 'subscribed', code: meta.code, channelType: meta.channelType }));

            if (meta.channelType === 'room' && meta.participantKey) {
              this.cancelDisconnectGrace(meta.code, meta.participantKey);
              void this.handleParticipantConnected(meta.code, meta.participantKey);
            }
          } else if (msg.type === 'ping') {
            this.safeSend(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(meta);
        if (meta.channelType === 'room' && meta.code && meta.participantKey) {
          const code = meta.code;
          const pKey = meta.participantKey;
          if (!this.hasActiveSocket(code, pKey)) {
            this.scheduleDisconnectGrace(code, pKey);
          }
        }
      });
    });
  }

  private graceKey(code: string, participantKey: string): string {
    return `${code.toUpperCase()}:${participantKey}`;
  }

  private hasActiveSocket(code: string, participantKey: string): boolean {
    const upper = code.toUpperCase();
    for (const client of this.clients) {
      if (
        client.channelType === 'room' &&
        client.code === upper &&
        client.participantKey === participantKey &&
        client.ws.readyState === WebSocket.OPEN
      ) {
        return true;
      }
    }
    return false;
  }

  cancelDisconnectGrace(code: string, participantKey: string) {
    const key = this.graceKey(code, participantKey);
    const existing = this.disconnectGraceTimers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.disconnectGraceTimers.delete(key);
    }
  }

  private scheduleDisconnectGrace(code: string, participantKey: string) {
    const key = this.graceKey(code, participantKey);
    this.cancelDisconnectGrace(code, participantKey);
    const timer = setTimeout(() => {
      this.disconnectGraceTimers.delete(key);
      if (!this.hasActiveSocket(code, participantKey)) {
        void this.handleParticipantDisconnected(code, participantKey);
      }
    }, DISCONNECT_GRACE_MS);
    this.disconnectGraceTimers.set(key, timer);
  }

  scheduleHostExpiryTimer(roomCode: string, deadlineMs: number) {
    const upper = roomCode.toUpperCase();
    this.clearHostExpiryTimer(upper);
    const delayMs = Math.max(0, deadlineMs - Date.now());
    const timer = setTimeout(() => {
      this.hostExpiryTimers.delete(upper);
      void this.expireRoomIfTimedOut(upper);
    }, delayMs);
    this.hostExpiryTimers.set(upper, timer);
  }

  clearHostExpiryTimer(roomCode: string) {
    const upper = roomCode.toUpperCase();
    const existing = this.hostExpiryTimers.get(upper);
    if (existing) {
      clearTimeout(existing);
      this.hostExpiryTimers.delete(upper);
    }
  }

  async handleParticipantConnected(roomCode: string, participantKey: string) {
    try {
      await this.withRoomLock(roomCode, async () => {
        const upper = roomCode.toUpperCase();
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, upper)).limit(1);
        if (!room || room.status === 'finished') return;

        const state = room.stateJson as unknown as AuthoritativeGameState;
        const expiryCheck = expireHostDisconnect(state, Date.now());
        if (expiryCheck.expired) {
          await this.commitExpiredRoom(room, expiryCheck.nextState);
          return;
        }

        const isHost = Boolean(room.hostUserId && participantKey === `u_${room.hostUserId}`);
        const { nextState, changed } = markParticipantConnection(state, participantKey, true, isHost);
        if (!changed) return;

        if (isHost) {
          this.clearHostExpiryTimer(upper);
        }

        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: nextState.status,
            stateJson: nextState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        this.broadcastRoomState(upper, toRoomMeta(updatedRoom), nextState);
      });
    } catch (err) {
      console.error(`Presence connect update failed for ${roomCode}/${participantKey}:`, err);
    }
  }

  async handleParticipantDisconnected(roomCode: string, participantKey: string) {
    try {
      await this.withRoomLock(roomCode, async () => {
        const upper = roomCode.toUpperCase();
        if (this.hasActiveSocket(upper, participantKey)) return;

        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, upper)).limit(1);
        if (!room || room.status === 'finished') return;

        const state = room.stateJson as unknown as AuthoritativeGameState;
        const isHost = Boolean(room.hostUserId && participantKey === `u_${room.hostUserId}`);
        const { nextState, changed } = markParticipantConnection(state, participantKey, false, isHost);
        if (!changed) return;

        const [updatedRoom] = await db
          .update(gameRooms)
          .set({
            status: nextState.status,
            stateJson: nextState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        if (isHost && nextState.hostDisconnectDeadlineMs) {
          this.scheduleHostExpiryTimer(upper, nextState.hostDisconnectDeadlineMs);
        }

        this.broadcastRoomState(upper, toRoomMeta(updatedRoom), nextState);
      });
    } catch (err) {
      console.error(`Presence disconnect update failed for ${roomCode}/${participantKey}:`, err);
    }
  }

  private async commitExpiredRoom(
    room: typeof gameRooms.$inferSelect,
    nextState: AuthoritativeGameState
  ) {
    this.clearHostExpiryTimer(room.code);
    const [updatedRoom] = await db
      .update(gameRooms)
      .set({
        status: 'finished',
        finishedAt: new Date(),
        stateJson: nextState as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .where(eq(gameRooms.id, room.id))
      .returning();

    if (this.onRoomFinished) {
      await this.onRoomFinished(updatedRoom, nextState);
    }
    this.broadcastRoomState(updatedRoom.code, toRoomMeta(updatedRoom), nextState);
    return { room: updatedRoom, state: nextState };
  }

  async expireRoomIfTimedOut(
    roomCode: string
  ): Promise<{ room: typeof gameRooms.$inferSelect; state: AuthoritativeGameState } | null> {
    try {
      return await this.withRoomLock(roomCode, async () => {
        const upper = roomCode.toUpperCase();
        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.code, upper)).limit(1);
        if (!room || room.status === 'finished') return null;

        const state = room.stateJson as unknown as AuthoritativeGameState;
        const { nextState, expired } = expireHostDisconnect(state, Date.now());
        if (!expired) {
          if (state.hostDisconnectDeadlineMs) {
            this.scheduleHostExpiryTimer(upper, state.hostDisconnectDeadlineMs);
          }
          return null;
        }

        return await this.commitExpiredRoom(room, nextState);
      });
    } catch (err) {
      console.error(`Failed checking host disconnect timeout for ${roomCode}:`, err);
      return null;
    }
  }

  async withRoomLock<T>(roomCode: string, fn: () => Promise<T>): Promise<T> {
    const key = roomCode.toUpperCase();
    const prev = this.roomLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => current);
    this.roomLocks.set(key, tail);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.roomLocks.get(key) === tail) {
        this.roomLocks.delete(key);
      }
    }
  }

  broadcastRoomState(roomCode: string, roomMeta: Record<string, unknown>, state: AuthoritativeGameState) {
    const upper = roomCode.toUpperCase();
    for (const client of this.clients) {
      if (client.channelType === 'room' && client.code === upper && client.ws.readyState === WebSocket.OPEN) {
        // Role-specific projection guarantees privateAnswerText is ONLY sent to the active questioner
        const projected = projectStateForParticipant(state, client.participantKey);
        this.safeSend(
          client.ws,
          JSON.stringify({
            type: 'room:state',
            room: roomMeta,
            game: projected,
          })
        );
      }
    }
  }

  broadcastCbtEvent(code: string, eventType: string, payload: Record<string, unknown>) {
    const upper = code.toUpperCase();
    for (const client of this.clients) {
      if (client.channelType === 'cbt' && client.code === upper && client.ws.readyState === WebSocket.OPEN) {
        this.safeSend(client.ws, JSON.stringify({ type: eventType, ...payload }));
      }
    }
  }

  scheduleBatchReplenishment(roomId: number, roomCode: string, courseId: number, topicIds: number[]) {
    void (async () => {
      try {
        await this.withRoomLock(roomCode, async () => {
          const [room] = await db.select().from(gameRooms).where(eq(gameRooms.id, roomId)).limit(1);
          if (!room) return;
          const state = room.stateJson as unknown as AuthoritativeGameState;
          if (!needsBatchReplenishment(state)) return;

          const flagged: AuthoritativeGameState = { ...state, batchGenerationInFlight: true };
          await db
            .update(gameRooms)
            .set({ stateJson: flagged as unknown as Record<string, unknown>, updatedAt: new Date() })
            .where(eq(gameRooms.id, roomId));
        });

        const [roomNow] = await db.select().from(gameRooms).where(eq(gameRooms.id, roomId)).limit(1);
        if (!roomNow || roomNow.status !== 'active') return;
        const currentState = roomNow.stateJson as unknown as AuthoritativeGameState;
        const excludeIds = currentState.questionQueue.map((q) => q.id);

        const nextBatch = await selectMixedQuestions({
          courseId,
          topicIds,
          count: 10,
          excludeIds,
          targetUsage: 'game',
          allowAiSupplement: true,
        });

        await this.withRoomLock(roomCode, async () => {
          const [latestRoom] = await db.select().from(gameRooms).where(eq(gameRooms.id, roomId)).limit(1);
          if (!latestRoom) return;
          const latestState = latestRoom.stateJson as unknown as AuthoritativeGameState;
          const updatedState = appendQuestionBatch(latestState, nextBatch);

          await db
            .update(gameRooms)
            .set({
              stateJson: updatedState as unknown as Record<string, unknown>,
              updatedAt: new Date(),
            })
            .where(eq(gameRooms.id, roomId));

          this.broadcastRoomState(roomCode, toRoomMeta(latestRoom), updatedState);
        });
      } catch (err) {
        console.error(`Background batch replenishment failed for room ${roomCode}:`, err);
      }
    })();
  }
}

export const realTimeHub = new RealTimeHub();
