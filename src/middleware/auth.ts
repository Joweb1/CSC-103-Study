import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUser;
  isSuperAdmin?: boolean;
}

export function isConfiguredSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const raw = process.env['SUPER_ADMIN_EMAIL'] ?? '';
  const allowed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return false;
  return allowed.includes(email.trim().toLowerCase());
}

const lastActiveByUserId = new Map<number, number>();

export function getUserLastActiveMs(userId: number): number | null {
  return lastActiveByUserId.get(userId) ?? null;
}

export async function syncFirebaseUser(decoded: DecodedIdToken): Promise<DbUser> {
  const email = (decoded.email ?? '').trim().toLowerCase();
  const displayName = decoded.name || email.split('@')[0] || 'Student';
  const avatarUrl = decoded.picture ?? null;
  const role = isConfiguredSuperAdminEmail(email) ? 'super_admin' : 'student';

  try {
    const rows = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        displayName,
        avatarUrl,
        role,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
          avatarUrl,
          role,
          updatedAt: new Date(),
        },
      })
      .returning();

    const dbUser = rows[0];
    if (dbUser?.id) {
      lastActiveByUserId.set(dbUser.id, Date.now());
    }
    return dbUser;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Authentication sync failed. Please try again.', { cause: error });
  }
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const dbUser = await syncFirebaseUser(decoded);
    req.dbUser = dbUser;
    req.isSuperAdmin = dbUser.role === 'super_admin' && isConfiguredSuperAdminEmail(dbUser.email);
  } catch (error) {
    console.error('optionalAuth verification or DB user sync failed:', error);
  }
  next();
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const dbUser = await syncFirebaseUser(decoded);
    req.dbUser = dbUser;
    req.isSuperAdmin = dbUser.role === 'super_admin' && isConfiguredSuperAdminEmail(dbUser.email);
    next();
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

export async function requireSuperAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuth(req, res, () => {
    if (!req.isSuperAdmin || !req.dbUser) {
      res.status(403).json({
        error: 'Access denied. Only the configured Super-Admin account can access administrative tools.',
      });
      return;
    }
    next();
  });
}

export async function getUserById(userId: number) {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ?? null;
}
