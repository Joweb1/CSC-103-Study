import crypto from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cbtSessions,
  courseDocuments,
  courses,
  flashcardCollections,
  gameRooms,
  knowledgeChunks,
  lectures,
  platformSettings,
  questions,
  topics,
  userFlashcardProgress,
} from '../db/schema.ts';
import { computeSimilarityHash } from '../engine/similarity.ts';

let seedPromise: Promise<number> | null = null;

interface SeedChunkDef {
  subtopic: string;
  heading: string;
  content: string;
  definitions: Array<{ term: string; definition: string }>;
  sourcePage: string;
}

interface SeedQuestionDef {
  q: string;
  a: string;
  exp: string;
  opts: [string, string, string, string];
  correct: number;
  diff: 'easy' | 'medium' | 'hard';
  type: 'definition' | 'application' | 'scenario' | 'conceptual' | 'mcq';
  subtopic: string;
  page: string;
}

interface SeedLectureDocDef {
  lectureNumber: number;
  lectureTitle: string;
  docTitle: string;
  fileName: string;
  pageCount: number;
  estimatedFileSize: number;
  extractionNotes: string;
  slug: string;
  topicTitle: string;
  subtopic: string;
  description: string;
  accentColor: string;
  illustrationKey: string;
  estimatedMinutes: number;
  isNew: boolean;
  chunks: SeedChunkDef[];
  questions: SeedQuestionDef[];
}

export const OFFICIAL_CURRICULUM_DOCS: SeedLectureDocDef[] = [
  // ===========================================================================
  // LECTURE 1: MEANING & HISTORY OF COMPUTERS — GENERATIONS OF COMPUTERS
  // ===========================================================================
  {
    lectureNumber: 1,
    lectureTitle: 'Lecture 1: Meaning & History of Computers — Generations of Computers',
    docTitle: 'Lecture 1 — Meaning & History of Computers (Generations of Computers)',
    fileName: 'Lecture_1_Meaning_History_and_Generations_of_Computers.pdf',
    pageCount: 20,
    estimatedFileSize: 1843200,
    extractionNotes: 'Official CSC 103 lecture notes by Professor Benjamin Aribisala. Full 20-slide deck extracted into structured knowledge chunks.',
    slug: 'history-generations',
    topicTitle: 'History & Generations',
    subtopic: 'Meaning, Pioneers & Five Generations',
    description:
      'Definition of a computer, information-processing cycle, characteristics, system components, computing pioneers, and the five computer generations.',
    accentColor: '#7C5CFF',
    illustrationKey: 'cpu',
    estimatedMinutes: 10,
    isNew: true,
    chunks: [
      {
        subtopic: 'Core Concepts & Processing Cycle',
        heading: 'What Is a Computer, Data vs Information & Information-Processing Cycle',
        sourcePage: 'pp. 4–7',
        content:
          'A computer is an electronic, programmable device that accepts data as input, processes it according to instructions, stores data and results, and produces information as output. Data are raw facts or observations (names, numbers, dates, or measurements), whereas Information is data processed or organised to make it meaningful and useful (for example, individual test scores are data; a report showing totals and the class average is information). The Information-Processing Cycle consists of four core stages: INPUT (data and instructions enter the system) -> PROCESSING (instructions transform the data) -> OUTPUT (results are presented to the user) -> STORAGE (data and results are kept for later), with Communication allowing computers and other devices to exchange data across networks. Major characteristics of computers include Speed, Accuracy (when data, instructions, and hardware are correct), Storage, Automation, and Versatility. Limitations include needing electrical power, potential failure or cyberattack, financial cost, and producing misleading results from bad input.',
        definitions: [
          { term: 'Computer', definition: 'An electronic, programmable device that accepts data as input, processes it according to instructions, stores data and results, and outputs information.' },
          { term: 'Data', definition: 'Raw facts or observations such as names, numbers, dates, or measurements.' },
          { term: 'Information', definition: 'Data processed or organised to make it meaningful and useful.' },
          { term: 'Information-Processing Cycle', definition: 'The sequence of Input, Processing, Output, and Storage supported by network Communication.' },
        ],
      },
      {
        subtopic: 'Components & Types of Computers',
        heading: 'Components of a Computer System, CBIS & Types of Computers',
        sourcePage: 'pp. 8–9',
        content:
          'A computer system combines Hardware (physical parts: keyboard, CPU, memory, drives, screen, and network equipment) and Software (the set of programs and instructions that tell a computer what to do). Types of software include System Software (operating systems, drivers, utilities), Application Software (Excel, MS Word), and Programming Software (tools used to create, test, and maintain programs). A Computer-Based Information System (CBIS) also includes People (users, operators, developers, administrators), Data (data being processed), and Procedure (rules for doing the work). Types of computers include Supercomputers (demanding scientific calculations, climate modelling, simulation), Mainframes (large transaction volumes and many concurrent users), Servers (provide services and resources to other computers over a network), Workstations (high-performance systems for engineering, analysis, and visualisation), Personal computers (desktops and laptops for work, study, and general use), and Mobile & embedded systems (smartphones, tablets, and processors inside vehicles or appliances).',
        definitions: [
          { term: 'Hardware', definition: 'Physical parts of a computer system including keyboard, CPU, memory, drives, screen, and network equipment.' },
          { term: 'CBIS Procedure', definition: 'Rules and documented steps governing how work is performed in a computer-based information system.' },
          { term: 'Mainframe', definition: 'High-capacity computer designed for large transaction volumes and many concurrent users.' },
        ],
      },
      {
        subtopic: 'Computing History & Five Generations',
        heading: 'Computing Timeline, Pioneers & Five Computer Generations',
        sourcePage: 'pp. 10–20',
        content:
          'Key historical computing milestones: Ancient Abacus (counting and arithmetic), 1617 Napier’s bones (numbered rods aiding multiplication and division), 1640s Pascaline (mechanical addition and subtraction), 17th c. Leibniz’s Stepped reckoner (mechanical calculator), 19th c. Charles Babbage (designed the Difference Engine and proposed the Analytical Engine resembling a general-purpose computer) and Ada Lovelace (wrote influential notes describing sequences of operations for the Analytical Engine; recognised for pioneering programming concepts), 1890 Herman Hollerith (punched-card tabulating equipment for the 1890 U.S. census), Colossus (specialised British wartime codebreaking computer), 1940s ENIAC (early general-purpose electronic digital computer in the US), and the Stored-program concept (instructions stored in memory alongside data). The Five Generations of Computers: 1st Generation (1940s–mid-1950s) used Vacuum tubes (very large, expensive, power-hungry, high heat; punched cards/paper tape; examples: ENIAC, UNIVAC I, EDSAC). 2nd Generation (mid-1950s–mid-1960s) used Transistors (smaller, more reliable, lower power, less heat; magnetic-core memory, magnetic tape/disks; Assembly, FORTRAN, COBOL; examples: IBM 1401, IBM 7090/7094). 3rd Generation (mid-1960s–early 1970s) used Integrated Circuits (ICs on semiconductor chips; multiprogramming, time-sharing, keyboards and monitors; examples: IBM System/360, DEC PDP-8). 4th Generation (1970s onward) used Microprocessors and VLSI (PCs, laptops, embedded systems, GUIs, networks, internet; examples: IBM PC, Apple Macintosh; challenges: rapid obsolescence, cybersecurity, e-waste). 5th Generation focuses on AI-oriented and advanced computing (pattern recognition, NLP, speech recognition, computer vision, robotics, parallel/distributed computing, GPUs/AI chips, cloud services; considerations: bias, privacy, accountability, security, energy). Trends across generations: smaller size, higher speed/capacity, lower cost per operation, better reliability, richer usability, and ubiquitous connectivity across Education, Healthcare, Banking & commerce, Government, Science & agriculture, and Communication & industry.',
        definitions: [
          { term: 'Stored-Program Concept', definition: 'Foundational principle where program instructions are stored in computer memory alongside data.' },
          { term: 'VLSI', definition: 'Very-Large-Scale Integration, enabling microprocessors and personal computers in the Fourth Generation.' },
          { term: 'Analytical Engine', definition: 'Charles Babbage’s 19th-century design proposing a general-purpose programmable computer.' },
        ],
      },
    ],
    questions: [
      {
        q: 'In introductory computer science, what is the difference between data and information?',
        a: 'Data are raw facts or observations (like individual test scores), whereas information is processed or organised data that is meaningful and useful (like a class average report).',
        exp: 'Lecture 1 (p. 5) contrasts raw facts (names, numbers, dates) with processed, meaningful output such as totals and class averages.',
        opts: [
          'Data are processed reports, while information consists of raw numbers',
          'Data are raw facts or observations, while information is processed and organised data that is meaningful',
          'Data only exist in hardware, while information only exists on the internet',
          'Data and information are identical terms in computing',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Core Concepts',
        page: 'p. 5',
      },
      {
        q: 'What are the four core stages of the Information-Processing Cycle in order?',
        a: 'Input → Processing → Output → Storage (supported by Communication across networks).',
        exp: 'Data and instructions enter via Input, are transformed during Processing, presented via Output, and kept for later in Storage.',
        opts: [
          'Storage → Input → Output → Processing',
          'Input → Output → Storage → Processing',
          'Input → Processing → Output → Storage',
          'Processing → Input → Storage → Output',
        ],
        correct: 2,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Information-Processing Cycle',
        page: 'p. 6',
      },
      {
        q: 'Which of the following is listed as a limitation of computers rather than a characteristic?',
        a: 'Computers require power, can fail or be attacked, cost money, and produce misleading results from bad input.',
        exp: 'Speed, Accuracy, Storage, Automation, and Versatility are core strengths, while power dependence, failure, cyberattacks, and bad-input errors are limitations.',
        opts: [
          'Versatility across writing, design, and analysis',
          'High-speed automation with minimal intervention',
          'Dependence on electrical power and susceptibility to bad input or cyberattack',
          'Compact storage of large volumes of data',
        ],
        correct: 2,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Characteristics & Limitations',
        page: 'p. 7',
      },
      {
        q: 'In a Computer-Based Information System (CBIS), what does the "Procedure" component refer to?',
        a: 'The rules and documented steps for doing the work.',
        exp: 'Lecture 1 (p. 8) defines CBIS components as People (users, operators, developers, administrators), Data (being processed), and Procedure (rules for doing the work).',
        opts: [
          'Physical parts like keyboards and monitors',
          'Rules for doing the work',
          'Raw electrical signals inside the CPU',
          'Commercial spreadsheet files only',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'System Components',
        page: 'p. 8',
      },
      {
        q: 'Which category of computer is specifically designed to handle large transaction volumes and many concurrent users?',
        a: 'Mainframes.',
        exp: 'Mainframes handle high-volume enterprise transactions and many concurrent users, whereas supercomputers focus on scientific simulation and climate modelling.',
        opts: ['Workstations', 'Mainframes', 'Embedded controllers', 'Personal laptops'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Types of Computers',
        page: 'p. 9',
      },
      {
        q: 'Which type of computer is primarily used for demanding scientific calculations, climate modelling, and large-scale simulations?',
        a: 'Supercomputers.',
        exp: 'Supercomputers deliver extreme computational throughput for scientific calculations, climate modelling, and simulation.',
        opts: ['Mainframes', 'Servers', 'Supercomputers', 'Personal computers'],
        correct: 2,
        diff: 'easy',
        type: 'application',
        subtopic: 'Types of Computers',
        page: 'p. 9',
      },
      {
        q: 'Which 1617 calculating aid used numbered rods to assist with multiplication and division?',
        a: 'Napier’s bones.',
        exp: 'On the computing history timeline (p. 10), Napier’s bones (1617) used numbered rods to aid multiplication and division.',
        opts: ['Abacus', 'Pascaline', 'Napier’s bones', 'Stepped reckoner'],
        correct: 2,
        diff: 'medium',
        type: 'definition',
        subtopic: 'History of Computing',
        page: 'p. 10',
      },
      {
        q: 'Who developed punched-card tabulating equipment used for the 1890 U.S. census?',
        a: 'Herman Hollerith.',
        exp: 'Herman Hollerith built punched-card tabulating machines that automated data processing for the 1890 U.S. census.',
        opts: ['Charles Babbage', 'Herman Hollerith', 'Blaise Pascal', 'Gottfried Leibniz'],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Computing Pioneers',
        page: 'p. 11',
      },
      {
        q: 'Why is Ada Lovelace recognised in computing history?',
        a: 'She wrote influential notes describing sequences of operations for Babbage’s Analytical Engine and pioneered programming concepts.',
        exp: 'Lecture 1 (p. 11) highlights Ada Lovelace’s notes on operational sequences for the Analytical Engine as foundational to programming.',
        opts: [
          'She invented the vacuum tube in the 1940s',
          'She built the Colossus wartime codebreaking computer',
          'She wrote notes describing sequences of operations for the Analytical Engine, pioneering programming concepts',
          'She designed the IBM System/360 mainframe',
        ],
        correct: 2,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Computing Pioneers',
        page: 'p. 11',
      },
      {
        q: 'What is the Stored-Program Concept that became foundational to modern general-purpose computing?',
        a: 'Storing program instructions in computer memory alongside the data being processed.',
        exp: 'Keeping instructions and data together in memory allows a general-purpose machine to switch tasks without physical rewiring.',
        opts: [
          'Saving printed output onto punched cards only',
          'Storing instructions in memory alongside data',
          'Using vacuum tubes exclusively for arithmetic',
          'Running only one fixed hardwired calculation per machine',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Computing Pioneers',
        page: 'p. 11',
      },
      {
        q: 'What was the dominant electronic switching technology of First Generation computers (1940s to mid-1950s)?',
        a: 'Vacuum tubes.',
        exp: 'First Generation machines such as ENIAC, UNIVAC I, and EDSAC relied on vacuum tubes, making them huge, expensive, power-hungry, and hot.',
        opts: ['Transistors', 'Vacuum tubes', 'Integrated circuits', 'Microprocessors'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Five Generations',
        page: 'p. 13',
      },
      {
        q: 'Which pair of computers are classic examples of First Generation systems?',
        a: 'ENIAC and UNIVAC I (along with EDSAC).',
        exp: 'ENIAC, UNIVAC I, and EDSAC represent First Generation vacuum-tube computers.',
        opts: [
          'IBM 1401 and IBM 7090',
          'IBM System/360 and DEC PDP-8',
          'ENIAC and UNIVAC I',
          'IBM PC and Apple Macintosh',
        ],
        correct: 2,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'First Generation',
        page: 'p. 13',
      },
      {
        q: 'Which generation of computers replaced vacuum tubes with transistors and saw the spread of FORTRAN and COBOL?',
        a: 'Second Generation (mid-1950s to mid-1960s).',
        exp: 'Second Generation machines (e.g., IBM 1401, IBM 7090/7094) used transistors, magnetic-core memory, and high-level languages like FORTRAN and COBOL.',
        opts: ['First Generation', 'Second Generation', 'Third Generation', 'Fourth Generation'],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Second Generation',
        page: 'p. 14',
      },
      {
        q: 'What major technology defined Third Generation computers (mid-1960s to early 1970s), such as the IBM System/360 and DEC PDP-8?',
        a: 'Integrated circuits (ICs) placing multiple components on semiconductor chips.',
        exp: 'Integrated circuits boosted reliability and lowered cost per operation while supporting multiprogramming, time-sharing, keyboards, and monitors.',
        opts: [
          'Vacuum tubes and paper tape',
          'Magnetic-core drums only',
          'Integrated circuits on semiconductor chips',
          'Neural Processing Units (NPUs)',
        ],
        correct: 2,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Third Generation',
        page: 'p. 15',
      },
      {
        q: 'Which generation introduced microprocessors and Very-Large-Scale Integration (VLSI), making personal computers like the IBM PC and Apple Macintosh practical?',
        a: 'Fourth Generation (1970s onward).',
        exp: 'Fourth Generation computing combined microprocessors, VLSI, graphical user interfaces, networks, and the internet.',
        opts: ['Second Generation', 'Third Generation', 'Fourth Generation', 'First Generation'],
        correct: 2,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Fourth Generation',
        page: 'p. 16',
      },
      {
        q: 'What is the defining theme and processing approach of Fifth Generation computing?',
        a: 'AI-oriented, knowledge-based, and advanced computing powered by parallel/distributed processing, GPUs, and AI chips.',
        exp: 'Fifth Generation computing spans pattern recognition, NLP, speech recognition, computer vision, robotics, cloud infrastructure, and ethical considerations like bias and privacy.',
        opts: [
          'Punched-card batch tabulation',
          'Single-user vacuum-tube calculation',
          'AI-oriented and advanced parallel/distributed computing with specialised GPUs and AI chips',
          'Mechanical gear-driven arithmetic',
        ],
        correct: 2,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Fifth Generation',
        page: 'p. 17',
      },
      {
        q: 'What was Colossus in the history of computing?',
        a: 'A specialised British wartime codebreaking computer.',
        exp: 'Lecture 1 (p. 11) identifies Colossus as a specialised British wartime codebreaking computer.',
        opts: [
          'An ancient bead-based counting frame',
          'A specialised British wartime codebreaking computer',
          'The first Apple Macintosh desktop',
          'A Fourth Generation spreadsheet software suite',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Computing Pioneers',
        page: 'p. 11',
      },
      {
        q: 'Which statement accurately describes the five-generation model of computers?',
        a: 'It is a helpful teaching framework, though historical dates and boundaries overlap rather than being strictly separate.',
        exp: 'Lecture 1 (pp. 12 & 18) emphasizes that generation dates overlap and categories are not perfectly strict.',
        opts: [
          'Each generation ended on a single exact calendar day worldwide',
          'Dates and boundaries vary; generations overlap and form a teaching framework',
          'Only the first three generations used electricity',
          'Transistors were abandoned before integrated circuits were invented',
        ],
        correct: 1,
        diff: 'hard',
        type: 'conceptual',
        subtopic: 'Comparing Generations',
        page: 'p. 18',
      },
    ],
  },

  // ===========================================================================
  // LECTURE 2: PROGRAM DEVELOPMENT TOOLS — FLOW CHARTS & ALGORITHMS
  // ===========================================================================
  {
    lectureNumber: 2,
    lectureTitle: 'Lecture 2: Program Development Tools — Flow Charts & Algorithms',
    docTitle: 'Lecture 2 — Program Development Tools: Flow Charts & Algorithms',
    fileName: 'Lecture_2_Program_Development_Tools_Flowcharts_and_Algorithms.pdf',
    pageCount: 9,
    estimatedFileSize: 1290240,
    extractionNotes: 'Official CSC 103 lecture notes covering ISO 5807/ANSI flowchart symbols, Knuth’s algorithm criteria, Bohm-Jacopini control constructs, 4 worked examples, and 8 practice MCQs.',
    slug: 'flowcharts-algorithms',
    topicTitle: 'Flowcharts & Algorithms',
    subtopic: 'ISO Symbols, Pseudocode & Control Constructs',
    description:
      'Program development tools, ISO/ANSI flowchart symbols, Knuth’s five algorithm criteria, Bohm-Jacopini constructs, pseudocode, and dry-run tracing.',
    accentColor: '#38BDF8',
    illustrationKey: 'algorithm',
    estimatedMinutes: 10,
    isNew: true,
    chunks: [
      {
        subtopic: 'Program Development Tools & Flowchart Symbols',
        heading: 'Comparison of Design Tools, Flowchart Types & ISO 5807/ANSI Symbols',
        sourcePage: 'pp. 1–3',
        content:
          'Program development tools are structured aids, methodologies, and notation systems used during the SDLC to design, visualize, code, test, and maintain programs. Primary design tools: Flow Chart (graphical diagram using standardized geometric shapes and arrows for immediate visual clarity of branches and loops), Algorithm (numbered, precise, step-by-step finite instructions in plain language for mathematical precision), and Pseudocode (structured English mixed with programming keywords like IF, WHILE, SET; translates almost 1-to-1 into Python, Java, or C++). Types of Flow Charts: Program Flow Chart (detailed step-by-step logic inside one program), System Flow Chart (data flow across hardware, databases, files, and external users), and Process/Workflow Flow Chart (business or operational procedures). ISO 5807 / ANSI Standard Flowchart Symbols: Terminal (Oval/Stadium: START, END/STOP — one flowline exits START, flowlines only enter END), Input/Output (Parallelogram: INPUT age, PRINT total_bill), Process (Rectangle: internal calculations/assignments like sum = a + b, count = count + 1; one incoming and one outgoing arrow), Decision (Diamond: logical True/False or Yes/No comparison with one incoming arrow and two or three clearly labeled outgoing branches), Flowline (Directional Arrow: standard top-to-bottom and left-to-right flow), On-Page Connector (Small Circle with matching letters/numbers to link distant parts on the same page), Off-Page Connector (Pentagon/Home Plate linking across separate pages), and Predefined Process (Double-Bar Rectangle representing a named subroutine/function like CALL SortArray()). Common beginner mistakes include using a Rectangle instead of a Parallelogram for INPUT/PRINT, putting calculations inside a Decision diamond, forgetting to update a loop counter (causing an infinite loop), and leaving the False branch unconnected.',
        definitions: [
          { term: 'Parallelogram (Flowchart)', definition: 'ISO/ANSI Input/Output symbol used for reading input or printing/displaying output.' },
          { term: 'Diamond (Flowchart)', definition: 'Decision symbol representing a True/False or Yes/No condition with clearly labeled outgoing branches.' },
          { term: 'On-Page Connector', definition: 'Small circle labeled with matching letters/numbers to connect distant parts of a flowchart on the same page.' },
          { term: 'Off-Page Connector', definition: 'Pentagon (home plate) symbol linking a flowchart continuation onto another page.' },
          { term: 'Predefined Process', definition: 'Double-bar rectangle representing a named subroutine or function defined in a separate flowchart.' },
        ],
      },
      {
        subtopic: 'Algorithms, Knuth’s Criteria & Control Constructs',
        heading: 'Knuth’s Five Characteristics, Bohm-Jacopini Constructs & Classic Algorithms',
        sourcePage: 'pp. 3–4',
        content:
          'An algorithm is a well-defined, step-by-step computational procedure that takes inputs, processes them through a finite sequence of unambiguous instructions, and produces a desired output. Knuth’s Five Essential Characteristics of a Good Algorithm: (1) Input (zero or more well-defined external inputs), (2) Output (at least one well-defined result), (3) Clarity / Definiteness (every step is exact and unambiguous, e.g. "Divide X by 2" not "Make X smaller"), (4) Finiteness (always terminates after a finite, countable number of steps; infinite loops violate finiteness), and (5) Feasibility / Effectiveness (every operation is basic enough to execute practically with available memory, time, and hardware). According to the Bohm-Jacopini Structured Program Theorem, any computable problem can be solved using combinations of three fundamental control constructs: Sequence (strictly linear one-after-another execution), Selection / Decision / Branching (IF...THEN...ELSE choosing between paths based on a Boolean condition), and Iteration / Looping / Repetition (WHILE or FOR loops repeating until a terminating condition is met). Pseudocode uses uppercase keywords (BEGIN, END, INPUT, PRINT, IF, ELSE, ENDIF, WHILE, ENDWHILE) and indentation. Classic algorithm categories: Searching Algorithms — Linear Search (checks items one by one, works on unsorted data) and Binary Search (repeatedly halves a sorted list for ultra-fast lookup); Sorting Algorithms — Bubble Sort (repeatedly swaps adjacent out-of-order elements) and Quicksort (divide-and-conquer pivot strategy).',
        definitions: [
          { term: 'Finiteness', definition: 'Knuth criterion requiring an algorithm to terminate after a finite, countable number of steps for all valid inputs.' },
          { term: 'Bohm-Jacopini Theorem', definition: 'Structured Program Theorem proving any computable problem can be built from Sequence, Selection, and Iteration.' },
          { term: 'Binary Search', definition: 'Searching algorithm that repeatedly halves a sorted list for fast lookup.' },
        ],
      },
      {
        subtopic: 'Worked Examples & Dry-Run Tracing',
        heading: 'Dry-Run Desk Checking: Temperature Conversion, Largest of 3, Sum of N & Factorial',
        sourcePage: 'pp. 4–9',
        content:
          'Worked Example 1 (Sequence — Celsius to Fahrenheit): F = (C * 9 / 5) + 32. Dry-run: C = 25 -> F = (25 * 9 / 5) + 32 = 45 + 32 = 77. Worked Example 2 (Selection — Largest of Three Numbers A, B, C): If A >= B AND A >= C then Max = A; else if B >= C then Max = B; else Max = C. Dry-run: A=14, B=29, C=21 -> Max = 29. Worked Example 3 (Iteration — Sum of First N Natural Numbers): Initialize Sum = 0, Count = 1; WHILE Count <= N DO Sum = Sum + Count; Count = Count + 1. For N = 4 -> Output = 10. For N = 3 -> condition Count <= N evaluates True 3 times (Count = 1, 2, 3) and False on Count = 4. Worked Example 4 (Selection + Iteration — Factorial N!): If N < 0 print "Invalid: Negative Input"; else initialize Fact = 1, i = 1; WHILE i <= N DO Fact = Fact * i; i = i + 1; PRINT Fact. For N = 5 -> Output = 120. For N = 0 -> N < 0 is False, Fact = 1, i = 1, condition 1 <= 0 is immediately False, loop is skipped and Output = 1 (matching 0! = 1).',
        definitions: [
          { term: 'Dry-Run (Desk Check)', definition: 'Tracing sample inputs (normal, zero, negative values) step-by-step through a flowchart or algorithm to verify every branch reaches END.' },
        ],
      },
    ],
    questions: [
      {
        q: 'Which standardized flowchart symbol must be used to represent reading a user’s age from the keyboard?',
        a: 'Parallelogram (Input/Output symbol).',
        exp: 'The Parallelogram is the standard ISO/ANSI Input/Output (I/O) symbol used for receiving input or displaying output.',
        opts: ['Rectangle', 'Diamond', 'Parallelogram', 'Oval'],
        correct: 2,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'ISO Flowchart Symbols',
        page: 'p. 8',
      },
      {
        q: 'How many flowlines (arrows) should normally exit a Decision symbol in a standard program flowchart?',
        a: 'Two (or three for multi-way comparisons), each clearly labeled.',
        exp: 'A Decision diamond evaluates a condition and branches into labeled outcomes such as True/False or Yes/No.',
        opts: [
          'Exactly one',
          'Two (or three for multi-way comparisons), each clearly labeled',
          'Zero, because it terminates the program',
          'Four unlabeled arrows',
        ],
        correct: 1,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'ISO Flowchart Symbols',
        page: 'p. 8',
      },
      {
        q: 'An algorithm enters a loop where counter variable "i" is never incremented, causing "i <= 10" to remain True forever. Which characteristic of a good algorithm is violated?',
        a: 'Finiteness.',
        exp: 'Finiteness requires every algorithm to terminate after a finite number of steps. An infinite loop violates finiteness.',
        opts: ['Feasibility', 'Input', 'Finiteness', 'Output'],
        correct: 2,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'Knuth’s Criteria',
        page: 'p. 8',
      },
      {
        q: 'Which algorithmic control construct executes statements strictly one after another in order without branching or repeating?',
        a: 'Sequence.',
        exp: 'Sequence represents linear, top-to-bottom step execution with no conditional jumps or loops.',
        opts: ['Iteration', 'Selection', 'Sequence', 'Recursion'],
        correct: 2,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'Control Constructs',
        page: 'p. 8',
      },
      {
        q: 'In the Sum of First N Natural Numbers algorithm, if the user inputs N = 3, how many times will the condition "Is Count <= N?" evaluate to True?',
        a: '3 times.',
        exp: 'It evaluates to True for Count = 1, Count = 2, and Count = 3 (3 times), and evaluates to False on the 4th check when Count = 4.',
        opts: ['2 times', '3 times', '4 times', '0 times'],
        correct: 1,
        diff: 'medium',
        type: 'mcq',
        subtopic: 'Dry-Run Tracing',
        page: 'p. 8',
      },
      {
        q: 'Which symbol is used to connect two distant points of a complex flowchart on the SAME page without crossing flowlines?',
        a: 'On-page connector (Small Circle).',
        exp: 'A small circle labeled with a matching letter or number (e.g., A) connects distant sections on the same page cleanly.',
        opts: [
          'Off-page connector (Pentagon)',
          'On-page connector (Small Circle)',
          'Predefined process (Double-bar Rectangle)',
          'Terminal (Oval)',
        ],
        correct: 1,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'ISO Flowchart Symbols',
        page: 'p. 9',
      },
      {
        q: 'What is the primary purpose of writing pseudocode during software development?',
        a: 'To design program logic using structured English without worrying about strict programming language syntax.',
        exp: 'Pseudocode bridges human thought and code, allowing programmers to focus on algorithm logic before translating into Python, Java, or C++.',
        opts: [
          'To execute directly on a computer’s CPU without a compiler',
          'To design program logic using structured English without worrying about strict programming language syntax',
          'To replace software testing and debugging',
          'To automatically generate graphical user interfaces',
        ],
        correct: 1,
        diff: 'easy',
        type: 'mcq',
        subtopic: 'Pseudocode',
        page: 'p. 9',
      },
      {
        q: 'In the Factorial of N worked example, what will be the output if the user enters N = 0?',
        a: '1.',
        exp: 'For N = 0, "Is N < 0?" is False. Fact is initialized to 1 and i to 1. Since "1 <= 0" is immediately False, the loop is skipped and Fact (1) is printed — matching 0! = 1.',
        opts: ['Invalid: Negative Input', '0', '1', 'Infinite loop'],
        correct: 2,
        diff: 'medium',
        type: 'mcq',
        subtopic: 'Dry-Run Tracing',
        page: 'p. 9',
      },
      {
        q: 'Which ISO/ANSI flowchart shape represents a Predefined Process such as calling a subroutine like CALL SortArray()?',
        a: 'Double-Bar Rectangle.',
        exp: 'A Double-Bar Rectangle denotes a named subroutine, function, or module whose detailed steps are defined elsewhere.',
        opts: ['Oval / Stadium', 'Pentagon / Home Plate', 'Double-Bar Rectangle', 'Parallelogram'],
        correct: 2,
        diff: 'medium',
        type: 'definition',
        subtopic: 'ISO Flowchart Symbols',
        page: 'p. 3',
      },
      {
        q: 'Which flowchart symbol indicates that a flowchart continues onto a SEPARATE page?',
        a: 'Off-Page Connector (Pentagon / Home Plate).',
        exp: 'Matching labels inside pentagon/home-plate symbols link the exit on Page 1 to the entry on Page 2.',
        opts: [
          'Small Circle',
          'Pentagon / Home Plate (Off-Page Connector)',
          'Diamond',
          'Rectangle',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'ISO Flowchart Symbols',
        page: 'p. 3',
      },
      {
        q: 'What are the five essential characteristics of a good algorithm according to Knuth’s Criteria?',
        a: 'Input, Output, Clarity (Definiteness), Finiteness, and Feasibility (Effectiveness).',
        exp: 'Lecture 2 (pp. 3–4) lists Knuth’s 5 criteria: Input, Output, Clarity/Definiteness, Finiteness, and Feasibility/Effectiveness.',
        opts: [
          'Speed, Graphics, Portability, Encryption, and Cost',
          'Input, Output, Clarity (Definiteness), Finiteness, and Feasibility (Effectiveness)',
          'Sequence, Selection, Iteration, Recursion, and Compilation',
          'Hardware, Software, People, Data, and Procedure',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Knuth’s Criteria',
        page: 'pp. 3–4',
      },
      {
        q: 'What does the Bohm-Jacopini Structured Program Theorem state?',
        a: 'Any computable problem can be solved using combinations of just three basic control structures: Sequence, Selection, and Iteration.',
        exp: 'Sequence, Selection (Decision/Branching), and Iteration (Looping) form the universal building blocks of structured programming.',
        opts: [
          'Every program must use at least five different flowchart symbols',
          'Any computable problem can be solved using Sequence, Selection, and Iteration',
          'Binary search always runs faster than linear search even on unsorted arrays',
          'Pseudocode must be compiled directly into assembly',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Control Constructs',
        page: 'p. 4',
      },
      {
        q: 'How does Binary Search differ from Linear Search?',
        a: 'Linear Search checks items one by one and works on unsorted data, while Binary Search repeatedly halves a sorted list for ultra-fast lookup.',
        exp: 'Binary Search requires sorted input so it can discard half the remaining search space on every comparison.',
        opts: [
          'Binary Search works only on unsorted lists, while Linear Search requires sorted lists',
          'Linear Search checks items one by one (works on unsorted data); Binary Search repeatedly halves a sorted list',
          'Binary Search swaps adjacent items, while Linear Search uses a pivot',
          'They have identical performance on all datasets',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Classic Algorithms',
        page: 'p. 4',
      },
      {
        q: 'Which sorting algorithm uses a divide-and-conquer pivot strategy rather than repeatedly swapping adjacent out-of-order elements?',
        a: 'Quicksort (whereas Bubble Sort repeatedly swaps adjacent elements).',
        exp: 'Lecture 2 (p. 4) contrasts Bubble Sort (adjacent swaps) with Quicksort (divide-and-conquer pivot strategy).',
        opts: ['Bubble Sort', 'Quicksort', 'Linear Search', 'Binary Search'],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Classic Algorithms',
        page: 'p. 4',
      },
      {
        q: 'Which type of flowchart illustrates how data flows across major hardware components, databases, files, and external users in an entire information system?',
        a: 'System Flow Chart.',
        exp: 'Program Flow Charts focus on logic inside one program; System Flow Charts depict system-wide hardware, database, and file data flows.',
        opts: ['Program Flow Chart', 'System Flow Chart', 'Pseudocode Chart', 'Decision Table'],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Types of Flowcharts',
        page: 'p. 2',
      },
      {
        q: 'Using the Celsius-to-Fahrenheit algorithm F = (C * 9 / 5) + 32, what output does a dry-run produce when C = 25?',
        a: '77.',
        exp: '(25 * 9 / 5) + 32 = 45 + 32 = 77.',
        opts: ['57', '68', '77', '82'],
        correct: 2,
        diff: 'easy',
        type: 'application',
        subtopic: 'Dry-Run Tracing',
        page: 'p. 5',
      },
      {
        q: 'Why is writing "Make X smaller" considered a bad step in an algorithm?',
        a: 'It violates Clarity (Definiteness) because it is ambiguous rather than exact (unlike "Divide X by 2").',
        exp: 'Knuth’s Clarity/Definiteness criterion demands crystal-clear, exact, unambiguous instructions.',
        opts: [
          'It violates Input because X is a variable',
          'It violates Clarity (Definiteness) because it is ambiguous',
          'It violates Finiteness because division is infinite',
          'It requires an off-page connector',
        ],
        correct: 1,
        diff: 'medium',
        type: 'scenario',
        subtopic: 'Knuth’s Criteria',
        page: 'p. 3',
      },
      {
        q: 'Which of the following is a common beginner mistake when drawing a program flowchart?',
        a: 'Putting a calculation inside a Decision diamond or using a Rectangle for INPUT/PRINT statements.',
        exp: 'Lecture 2 (p. 3) warns that Decision diamonds are strictly for True/False questions and INPUT/PRINT require Parallelograms, not Rectangles.',
        opts: [
          'Drawing the main flow top-to-bottom and left-to-right',
          'Labeling Decision branches with True/False or Yes/No',
          'Putting a calculation inside a Decision diamond',
          'Dry-running the chart with zero and negative test values',
        ],
        correct: 2,
        diff: 'easy',
        type: 'scenario',
        subtopic: 'Flowchart Best Practices',
        page: 'p. 3',
      },
    ],
  },

  // ===========================================================================
  // LECTURE 3: COMPUTER SOFTWARE — OPERATING SYSTEMS & APPLICATION PACKAGES
  // ===========================================================================
  {
    lectureNumber: 3,
    lectureTitle: 'Lecture 3: Computer Software — Operating Systems & Application Packages',
    docTitle: 'Lecture 3 — Computer Software: Operating Systems & Application Packages',
    fileName: 'Lecture_3_Computer_Software_OS_and_Application_Packages.pdf',
    pageCount: 16,
    estimatedFileSize: 1638400,
    extractionNotes: 'Official Lecture 3 slide deck covering System vs Application Software, Operating System functions/types, CLI vs GUI, and Core Application Packages.',
    slug: 'computer-software-os',
    topicTitle: 'Computer Software & OS',
    subtopic: 'Operating Systems & Application Packages',
    description:
      'System vs. application software, six core operating system functions, CLI vs. GUI, OS categories (RTOS, Mobile, Multi-user), and core application packages.',
    accentColor: '#22C55E',
    illustrationKey: 'os',
    estimatedMinutes: 9,
    isNew: true,
    chunks: [
      {
        subtopic: 'Software Categories & OS Role',
        heading: 'Computer Software Definition, Two Major Categories & Operating System Role',
        sourcePage: 'pp. 3–5, 13–14',
        content:
          'Software consists of the instructions, programs, data, and documentation that tell computer hardware how to perform specific tasks. Hardware is the physical engine of a computing system; software provides the intelligence that directs and coordinates its components. Two major categories of software: System Software (manages and optimizes computer hardware operations and provides the platform on which application software runs) and Application Software (provides specific functionality directly to end-users to complete real-world tasks). An Operating System (OS) is the primary system program that controls and manages computer hardware resources, provides a common platform for applications, and serves as the intermediary linking users/applications to hardware. Execution chain: USER (requests a task) -> APPLICATION (provides task-specific tool) -> OPERATING SYSTEM (manages resources and provides the platform) -> HARDWARE (carries out physical operations). Key differences between OS and Application Packages: Primary goal (OS manages hardware/execution environment vs. App solves specific user/business tasks), Dependency (OS runs independently directly on hardware vs. App requires an OS to execute), User interaction (OS provides background management + shell/GUI vs. App provides direct front-end interactive interface), Execution (OS runs continuously from boot to shutdown vs. App executes on-demand when launched).',
        definitions: [
          { term: 'Computer Software', definition: 'Instructions, programs, data, and documentation that tell computer hardware how to perform specific tasks.' },
          { term: 'Operating System (OS)', definition: 'Primary system program that manages hardware resources, acts as an intermediary, and provides the platform for applications.' },
        ],
      },
      {
        subtopic: 'OS Key Functions & Types',
        heading: 'Six Core OS Functions, CLI vs GUI & Four Operating System Types',
        sourcePage: 'pp. 6–9',
        content:
          'Six Key Functions of an Operating System: (1) Processor Management / CPU Scheduling — allocates CPU execution time among competing processes (examples: Round Robin, First-Come First-Served, Priority Scheduling); (2) Memory Management — tracks primary memory (RAM), and allocates and de-allocates memory blocks for active programs; (3) File System Management — creates, organizes, deletes, reads, and updates files and directories on persistent storage; (4) Device / I/O Management — communicates with printers, graphics cards, and storage drives using drivers and buffers; (5) Security and Access Control — protects user data, supports authentication (passwords, biometrics), and restricts unauthorized access; (6) User Interface Provision — enables interaction via Command Line Interface (CLI: text commands typed into a prompt or shell) or Graphical User Interface (GUI: graphical elements including windows, icons, menus, and pointers). Four Types of Operating Systems: Single-user, single-tasking (one user, one task at a time; e.g., MS-DOS), Multi-user / multi-tasking (multiple users running multiple processes simultaneously with resource sharing; e.g., Linux, Unix, Windows Server), Real-Time OS / RTOS (processes data and responds to inputs within guaranteed, strict time constraints; e.g., FreeRTOS, VxWorks, QNX), and Mobile OS (optimized for touchscreens, power efficiency, and wireless connectivity; e.g., Android, iOS).',
        definitions: [
          { term: 'CPU Scheduling', definition: 'OS processor management allocating CPU execution time using algorithms such as Round Robin, First-Come First-Served, and Priority Scheduling.' },
          { term: 'Real-Time OS (RTOS)', definition: 'Operating system that processes data and responds to inputs within guaranteed, strict time constraints (e.g., FreeRTOS, VxWorks, QNX).' },
          { term: 'CLI vs GUI', definition: 'CLI uses typed text commands via a shell/prompt, while GUI uses graphical windows, icons, menus, and pointers.' },
        ],
      },
      {
        subtopic: 'Application Software & Packages',
        heading: 'Categories of Application Software & Core Application Packages',
        sourcePage: 'pp. 10–12',
        content:
          'Application software comprises programs designed to help end-users perform specific real-world tasks (drafting documents, analyzing numerical data, creating graphics, managing databases). Three Categories of Application Software: (1) Off-the-shelf / general-purpose packages (commercial mass-market software with standard requirements; e.g., Microsoft 365, Google Workspace, Adobe Creative Cloud), (2) Custom / tailored software (bespoke software built for a particular organization’s unique operational needs; e.g., custom banking core systems, military command software), and (3) Utility programs (system-support applications that optimize, analyze, and maintain operational health; e.g., antivirus, disk defragmenters, compression tools such as WinRAR). Five Core Application Packages: Word processors (text creation, formatting, typesetting — MS Word, Google Docs, LibreOffice Writer), Spreadsheets (data grids, numerical analysis, automated formulas, charting — MS Excel, Google Sheets, Apple Numbers), Database Management Systems / DBMS (structured data storage, indexing, SQL querying, record relationships — MS Access, MySQL, PostgreSQL, Oracle), Presentation software (visual slide-deck creation, animations, multimedia — MS PowerPoint, Google Slides, Keynote), and Graphics & media (vector editing, photo manipulation, video editing — Adobe Photoshop, Illustrator, Canva, GIMP).',
        definitions: [
          { term: 'Off-the-Shelf Software', definition: 'Commercial general-purpose software developed for a mass market (e.g., Microsoft 365, Google Workspace).' },
          { term: 'Custom / Tailored Software', definition: 'Bespoke software built for a specific organization to meet unique operational needs (e.g., banking core systems).' },
          { term: 'Utility Program', definition: 'System-support tool that optimizes, analyzes, and maintains computer health (e.g., antivirus, disk defragmenters, WinRAR).' },
        ],
      },
    ],
    questions: [
      {
        q: 'What are the two major categories of computer software?',
        a: 'System software and Application software.',
        exp: 'System software manages and optimizes hardware operations, while application software provides specific task functionality directly to end-users.',
        opts: [
          'Hardware and Firmware',
          'System software and Application software',
          'Spreadsheets and Browsers',
          'CLI software and Cloud software',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Software Categories',
        page: 'p. 4',
      },
      {
        q: 'Which statement best describes the relationship between hardware, the operating system, and application software?',
        a: 'User requests a task via an Application, which relies on the Operating System to manage resources and coordinate physical Hardware.',
        exp: 'Lecture 3 (p. 14) shows the stack: User -> Application -> Operating System -> Hardware.',
        opts: [
          'Applications run directly on bare hardware without an operating system',
          'User -> Application -> Operating System -> Hardware',
          'Operating Systems only launch after an application opens them',
          'Hardware controls software instructions without user input',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'OS Role',
        page: 'p. 14',
      },
      {
        q: 'Which CPU scheduling algorithms are cited in Lecture 3 as examples of OS processor management?',
        a: 'Round Robin, First-Come First-Served, and Priority Scheduling.',
        exp: 'Processor management allocates CPU execution time among competing processes using strategies like Round Robin, FCFS, and Priority Scheduling.',
        opts: [
          'Bubble Sort, Quicksort, and Binary Search',
          'Round Robin, First-Come First-Served, and Priority Scheduling',
          'SQL Indexing, Formatting, and Compression',
          'Encryption, Defragmentation, and Caching',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'OS Key Functions',
        page: 'p. 6',
      },
      {
        q: 'How does an Operating System communicate with peripheral hardware such as printers, graphics cards, and storage drives?',
        a: 'Through Device / I/O management using device drivers and buffers.',
        exp: 'Device / I/O management coordinates communication with peripheral hardware via drivers and buffers.',
        opts: [
          'Using spreadsheets and formulas',
          'Using device drivers and buffers under Device / I/O management',
          'By compiling user presentations directly',
          'Through custom banking software',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'OS Key Functions',
        page: 'p. 6',
      },
      {
        q: 'What is the primary responsibility of Memory Management in an Operating System?',
        a: 'Tracking primary memory (RAM), and allocating and de-allocating memory blocks for active programs.',
        exp: 'Memory management ensures each active program gets isolated RAM blocks and reclaims memory when programs finish.',
        opts: [
          'Organizing folders permanently on an external USB stick',
          'Tracking primary memory (RAM) and allocating/de-allocating memory blocks for active programs',
          'Designing graphical icons and windows',
          'Encrypting internet Wi-Fi packets only',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'OS Key Functions',
        page: 'p. 6',
      },
      {
        q: 'How does a Command Line Interface (CLI) differ from a Graphical User Interface (GUI)?',
        a: 'CLI relies on typed text commands in a prompt or shell, whereas GUI uses graphical elements like windows, icons, menus, and pointers.',
        exp: 'Lecture 3 (p. 8) contrasts text-based CLI shells with visual WIMP-style GUIs.',
        opts: [
          'CLI uses windows and icons, while GUI uses typed shell text',
          'CLI uses typed text commands via a prompt/shell, while GUI uses windows, icons, menus, and pointers',
          'CLI only exists on smartphones, while GUI only exists on servers',
          'CLI is application software, while GUI is hardware',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'User Interfaces',
        page: 'p. 8',
      },
      {
        q: 'Which Operating System type processes data and responds to inputs within guaranteed, strict time constraints (e.g., FreeRTOS, VxWorks, QNX)?',
        a: 'Real-Time OS (RTOS).',
        exp: 'RTOS systems are engineered for deterministic, strict real-time deadlines in embedded and safety-critical environments.',
        opts: [
          'Single-user, single-tasking OS',
          'Real-Time OS (RTOS)',
          'General-purpose desktop OS',
          'Presentation OS',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Types of OS',
        page: 'p. 9',
      },
      {
        q: 'MS-DOS is a classic example of which type of Operating System?',
        a: 'Single-user, single-tasking OS.',
        exp: 'MS-DOS allows one user to perform one task at a time.',
        opts: [
          'Multi-user / multi-tasking OS',
          'Single-user, single-tasking OS',
          'Real-Time OS (RTOS)',
          'Mobile OS',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Types of OS',
        page: 'p. 9',
      },
      {
        q: 'Which group lists valid examples of Multi-user / multi-tasking Operating Systems?',
        a: 'Linux, Unix, and Windows Server.',
        exp: 'Linux, Unix, and Windows Server allow multiple users to run multiple processes simultaneously with resource sharing.',
        opts: [
          'MS-DOS and FreeRTOS',
          'Linux, Unix, and Windows Server',
          'MS Word, Excel, and PowerPoint',
          'Android and WinRAR',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Types of OS',
        page: 'p. 9',
      },
      {
        q: 'What distinguishes Off-the-Shelf software from Custom / Tailored software?',
        a: 'Off-the-shelf software is mass-market commercial software (e.g., Microsoft 365), whereas custom software is bespoke and built for a specific organization’s unique needs (e.g., banking core systems).',
        exp: 'Lecture 3 (p. 11) contrasts mass-market general-purpose packages with bespoke organizational software.',
        opts: [
          'Off-the-shelf software is always free, while custom software cannot run on an OS',
          'Off-the-shelf targets a mass market with standard needs, while custom software is bespoke for a specific organization',
          'Custom software is only used for antivirus scanning',
          'Off-the-shelf software replaces the computer’s CPU',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Application Categories',
        page: 'p. 11',
      },
      {
        q: 'Antivirus tools, disk defragmenters, and file compression tools like WinRAR belong to which software category?',
        a: 'Utility programs.',
        exp: 'Utility programs are system-support applications that optimize, analyze, and maintain computer operational health.',
        opts: ['Presentation software', 'Utility programs', 'Custom military software', 'DBMS packages'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Application Categories',
        page: 'p. 11',
      },
      {
        q: 'Which core application package is designed for structured data storage, indexing, SQL querying, and record relationships?',
        a: 'Database Management System (DBMS) — e.g., MS Access, MySQL, PostgreSQL, Oracle.',
        exp: 'Lecture 3 (p. 12) lists MS Access, MySQL, PostgreSQL, and Oracle as core DBMS packages.',
        opts: ['Word processors', 'Presentation software', 'Database Management Systems (DBMS)', 'Graphics editors'],
        correct: 2,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Core Application Packages',
        page: 'p. 12',
      },
      {
        q: 'Which application package category includes Adobe Photoshop, Illustrator, Canva, and GIMP?',
        a: 'Graphics and media software.',
        exp: 'Graphics and media packages handle vector editing, photo manipulation, video editing, and digital artwork.',
        opts: ['Spreadsheets', 'Graphics and media', 'Database management systems', 'Operating systems'],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'Core Application Packages',
        page: 'p. 12',
      },
      {
        q: 'How does the execution lifecycle of an Operating System differ from that of an Application Package?',
        a: 'An Operating System runs continuously from system boot to shutdown, whereas an Application Package executes on-demand when launched by the user.',
        exp: 'Lecture 3 (p. 13) highlights continuous boot-to-shutdown OS execution versus on-demand application execution.',
        opts: [
          'Applications run from boot to shutdown, while the OS only runs when clicked',
          'The OS runs continuously from boot to shutdown, while applications execute on-demand when launched',
          'Both stop immediately after every keyboard press',
          'Neither depends on computer hardware',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'OS vs Applications',
        page: 'p. 13',
      },
      {
        q: 'Which OS function is responsible for creating, organizing, deleting, reading, and updating files and directories on persistent storage?',
        a: 'File system management.',
        exp: 'File system management governs persistent files and directory hierarchies on storage drives.',
        opts: ['Processor management', 'Memory management', 'File system management', 'User interface provision'],
        correct: 2,
        diff: 'easy',
        type: 'definition',
        subtopic: 'OS Key Functions',
        page: 'p. 6',
      },
      {
        q: 'Why is an Operating System required before an Application Package can execute?',
        a: 'Applications depend on the OS to manage hardware resources and provide a common execution environment/platform.',
        exp: 'Unlike an OS which runs directly on hardware, application software cannot directly coordinate CPU, RAM, and I/O devices without the OS platform.',
        opts: [
          'Applications cannot be downloaded without a spreadsheet',
          'Applications depend on the OS to manage hardware resources and provide an execution platform',
          'Only the OS can read English text',
          'Hardware refuses to power on unless MS Word is installed',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'OS vs Applications',
        page: 'pp. 5, 13',
      },
      {
        q: 'Android and iOS belong to which Operating System category?',
        a: 'Mobile OS (optimized for touchscreens, power efficiency, and wireless connectivity).',
        exp: 'Mobile OS platforms prioritize touch interaction, battery life, and wireless networking.',
        opts: ['Single-user single-tasking OS', 'Mobile OS', 'Real-Time OS', 'Mainframe Batch OS'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Types of OS',
        page: 'p. 9',
      },
      {
        q: 'Which OS function uses passwords and biometrics to protect user data and restrict unauthorized access?',
        a: 'Security and access control.',
        exp: 'Lecture 3 (p. 7) lists Security and access control as a core OS responsibility.',
        opts: ['Device / I/O management', 'Security and access control', 'Processor scheduling', 'Disk defragmentation'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'OS Key Functions',
        page: 'p. 7',
      },
    ],
  },

  // ===========================================================================
  // LECTURE 5: PERSONAL COMPUTERS AS EFFECTIVE PROBLEM-SOLVING TOOLS
  // ===========================================================================
  {
    lectureNumber: 5,
    lectureTitle: 'Lecture 5: Using Personal Computers as Effective Problem-Solving Tools',
    docTitle: 'Lecture 5 — Using Personal Computers as Effective Problem-Solving Tools (Present & Future)',
    fileName: 'Lecture_5_Personal_Computers_as_Problem_Solving_Tools.pdf',
    pageCount: 4,
    estimatedFileSize: 983040,
    extractionNotes: 'Official Lecture 5 handout covering PC as Cognitive Amplifier, Computational Thinking, 6-Stage Problem-Solving Lifecycle, Modern Toolkits, Local NPUs, and Ethics.',
    slug: 'pc-problem-solving',
    topicTitle: 'PC Problem Solving',
    subtopic: 'Computational Thinking, Toolkits & Future PCs',
    description:
      'PC as a cognitive amplifier, four pillars of computational thinking, six-stage problem-solving lifecycle, spreadsheets vs. scripting, local NPUs, and AI verification.',
    accentColor: '#FF7A45',
    illustrationKey: 'logic',
    estimatedMinutes: 8,
    isNew: true,
    chunks: [
      {
        subtopic: 'Cognitive Amplifier & Computational Thinking',
        heading: 'PC Core Strengths, GIGO, Four Pillars of Computational Thinking & 6-Stage Lifecycle',
        sourcePage: 'pp. 1, 3–4',
        content:
          'Modern Personal Computers function as general-purpose cognitive amplifiers extending human memory, analytical reasoning, visualization, and communication — far beyond passive consumption. Five Core Strengths of PCs in Problem Solving: Speed and Computational Precision, Massive Storage and Instant Retrieval, Simulation and "What-If" Experimentation, Programmability and Automation, and Global Connectivity and Distributed Collaboration. Because of GIGO (Garbage In, Garbage Out), effective PC problem solving follows a 6-Stage Computational Problem-Solving Lifecycle: (1) Problem Definition & Scoping, (2) Problem Decomposition & Abstraction, (3) Data Acquisition & Preparation, (4) Modeling & Algorithm Design, (5) Implementation & Execution, and (6) Verification, Validation & Iteration. Underpinning this lifecycle are the Four Pillars of Computational Thinking: Decomposition (dividing a daunting problem into discrete sub-tasks), Pattern Recognition (identifying recurring trends, anomalies, or structural similarities), Abstraction (filtering out noise to represent a system through essential parameters), and Algorithmic Design (constructing an unambiguous, finite sequence of logical steps).',
        definitions: [
          { term: 'Decomposition', definition: 'Breaking a complex problem into smaller, discrete, manageable sub-tasks.' },
          { term: 'Abstraction', definition: 'Filtering out irrelevant noise to represent a system through its essential parameters.' },
          { term: 'GIGO', definition: 'Garbage In, Garbage Out — ill-defined problems or flawed inputs inevitably yield flawed computer outputs.' },
        ],
      },
      {
        subtopic: 'Modern PC Software Toolkits & Case Study',
        heading: 'Spreadsheets, BI, Scientific Scripting, CAD & Scheduling Case Study',
        sourcePage: 'pp. 1–2, 4',
        content:
          'Present-day PC Problem-Solving Toolkits: Electronic Spreadsheets (Microsoft Excel, LibreOffice Calc, Google Sheets — XLOOKUP, INDEX-MATCH, PivotTables, Power Query ETL, Solver optimization, sensitivity tables); Business Intelligence & Visualization Suites (Power BI, Tableau — interactive KPI dashboards); High-Level Scripting & Data Science Languages (Python, R, MATLAB, Julia with libraries like NumPy, pandas, SciPy, Scikit-learn when spreadsheet row limits or rigid formulas fall short); Command-Line & Task Automation (Bash, PowerShell, Cron/Task Scheduler for batch renaming, backups, log parsing); Computer-Aided Design & Simulation (AutoCAD, SolidWorks, MATLAB Simulink, ANSYS for 3D prototyping and stress/thermal/fluid simulation); Knowledge Management & Academic Writing (LaTeX, Zotero, Obsidian, MS Office). Applied Example: Optimizing Departmental Course & Room Scheduling (45 courses, 25 lecturers, 12 lecture halls across 5 days) — instead of manually editing an error-prone Word table, using Excel Solver or a Python constraint-satisfaction script (OR-Tools) evaluates thousands of permutations in seconds to produce a clash-free timetable.',
        definitions: [
          { term: 'Power Query (ETL)', definition: 'Extract-Transform-Load tool in spreadsheets used for structured data cleaning and preparation.' },
          { term: 'Constraint-Satisfaction Solver', definition: 'Software tools like Excel Solver or Google OR-Tools that evaluate thousands of valid permutations to optimize schedules without clashes.' },
        ],
      },
      {
        subtopic: 'Future PC Paradigms & Ethical Best Practices',
        heading: 'AI-Native PCs (NPUs), Autonomous Agents, Digital Twins, Quantum & Risks',
        sourcePage: 'pp. 2–4',
        content:
          'Future Paradigms of PC Problem Solving: (1) AI-Native PCs and Local Neural Processing Units (NPUs) — heterogeneous CPU + GPU + NPU architectures run Small Language Models (SLMs), computer vision, and speech recognition locally for zero-latency responsiveness, offline availability, and strict data privacy (keeping confidential medical/legal records off external servers); (2) Natural Language Programming & Autonomous AI Agents — translating natural-language intent into executable Python scripts, SQL queries, and macros, shifting the human role toward system architect, prompt engineer, and critical verifier; (3) Hybrid Edge-Cloud Computing & Digital Twins (live virtual replicas of factories, smart campuses, or power grids fed by IoT telemetry to predict failures); (4) Spatial & Multimodal Interfaces (AR/VR headsets, voice, gesture, eye-tracking); (5) Quantum-Classical Hybrid Computing — PCs acting as classical front-ends via cloud quantum SDKs such as Qiskit. Challenges & Ethical Best Practices: Automation Complacency & AI Hallucinations (never blindly trust outputs; verify calculations independently), Algorithmic Bias & Data Quality (audit training datasets for fairness), Cybersecurity/Privacy/Data Loss (encrypted storage, MFA, regular software patching, automated 3-2-1 backups), and Digital Divide & Sustainability (optimize algorithms for efficiency across hardware tiers).',
        definitions: [
          { term: 'NPU (Neural Processing Unit)', definition: 'Dedicated AI processor inside modern PCs that runs Small Language Models locally with low latency, offline support, and strict privacy.' },
          { term: 'Automation Complacency', definition: 'Blindly trusting spreadsheet outputs, statistical models, or AI responses without independent verification.' },
          { term: '3-2-1 Backup Rule', definition: 'Resilient data-protection practice recommended alongside encryption, MFA, and patching to guard against data loss and ransomware.' },
        ],
      },
    ],
    questions: [
      {
        q: 'What are the Four Pillars of Computational Thinking taught in Lecture 5?',
        a: 'Decomposition, Pattern Recognition, Abstraction, and Algorithmic Design.',
        exp: 'Lecture 5 (p. 1) defines these four pillars as the transferable cognitive skillset underpinning computer-aided problem solving.',
        opts: [
          'Input, Processing, Output, and Storage',
          'Decomposition, Pattern Recognition, Abstraction, and Algorithmic Design',
          'Hardware, Software, Networking, and Cloud',
          'Spreadsheets, Databases, Presentations, and Browsers',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Computational Thinking',
        page: 'p. 1',
      },
      {
        q: 'Modeling campus traffic flow using arrival rates and road capacity while ignoring vehicle colors is an example of which Computational Thinking pillar?',
        a: 'Abstraction.',
        exp: 'Abstraction filters out irrelevant noise so a system is represented strictly through its essential parameters.',
        opts: ['Decomposition', 'Pattern Recognition', 'Abstraction', 'Iteration'],
        correct: 2,
        diff: 'easy',
        type: 'scenario',
        subtopic: 'Computational Thinking',
        page: 'p. 1',
      },
      {
        q: 'What does the acronym GIGO stand for in the Computational Problem-Solving Lifecycle?',
        a: 'Garbage In, Garbage Out — ill-defined problems or poor inputs inevitably produce flawed outputs.',
        exp: 'A personal computer cannot fix an ill-defined problem on its own; disciplined scoping and data preparation are essential.',
        opts: [
          'General Input, General Output',
          'Garbage In, Garbage Out',
          'Graphical Interface, Guided Operation',
          'Global Internet, Gateway Optimization',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Problem-Solving Lifecycle',
        page: 'p. 1',
      },
      {
        q: 'Which is the correct first stage of the six-stage Computational Problem-Solving Lifecycle?',
        a: 'Problem Definition & Scoping.',
        exp: 'The 6 stages proceed from (1) Problem Definition & Scoping -> (2) Decomposition & Abstraction -> (3) Data Acquisition & Preparation -> (4) Modeling & Algorithm Design -> (5) Implementation & Execution -> (6) Verification, Validation & Iteration.',
        opts: [
          'Implementation & Execution',
          'Data Acquisition & Preparation',
          'Problem Definition & Scoping',
          'Verification, Validation & Iteration',
        ],
        correct: 2,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Problem-Solving Lifecycle',
        page: 'p. 3',
      },
      {
        q: 'When should a researcher or analyst transition from an electronic spreadsheet (like Excel) to a high-level scripting language like Python or R?',
        a: 'When spreadsheet row limits or rigid formulas fall short, such as cleaning millions of records, running statistical hypothesis tests, or training machine learning models.',
        exp: 'Python libraries like NumPy, pandas, SciPy, and Scikit-learn unlock scalable processing beyond spreadsheet limits.',
        opts: [
          'Whenever they need to type a one-page letter',
          'When spreadsheet row limits or rigid formulas fall short for large datasets, statistical modeling, or ML',
          'Only when the computer has no operating system',
          'Spreadsheets can never do lookup functions or PivotTables',
        ],
        correct: 1,
        diff: 'medium',
        type: 'application',
        subtopic: 'PC Toolkits',
        page: 'p. 2',
      },
      {
        q: 'Which PC tools are best suited for transforming multi-table operational data into interactive visual KPI dashboards?',
        a: 'Business Intelligence & Visualization Suites such as Power BI and Tableau.',
        exp: 'Lecture 5 (p. 2) identifies Power BI and Tableau as BI suites for interactive visual dashboards revealing KPIs and bottlenecks.',
        opts: ['LaTeX and Zotero', 'Power BI and Tableau', 'AutoCAD and ANSYS', 'Bash and Cron'],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'PC Toolkits',
        page: 'p. 2',
      },
      {
        q: 'In the departmental course and room scheduling case study, why is Excel Solver or Python OR-Tools superior to manually editing a Word table?',
        a: 'It encodes room capacities, lecturer availability, and cohort rules to evaluate thousands of valid permutations in seconds without clashes.',
        exp: 'Constraint-satisfaction tools eliminate manual human errors and adapt immediately when constraints change.',
        opts: [
          'Word tables cannot display numbers',
          'Solver/OR-Tools evaluates thousands of permutations in seconds to produce a clash-free timetable',
          'Python scripts automatically build extra lecture halls',
          'Manual Word editing requires a quantum computer',
        ],
        correct: 1,
        diff: 'medium',
        type: 'scenario',
        subtopic: 'Applied Case Study',
        page: 'p. 4',
      },
      {
        q: 'What key advantages do dedicated Neural Processing Units (NPUs) in AI-Native PCs offer over cloud-only AI?',
        a: 'Zero-latency responsiveness, offline availability, and strict data privacy because Small Language Models run locally on the device.',
        exp: 'Sensitive medical, legal, or proprietary records can be analyzed on-device without uploading confidential data to external servers.',
        opts: [
          'They require constant gigabit internet to run',
          'Zero-latency responsiveness, offline availability, and strict local data privacy',
          'They replace the computer’s power supply and screen',
          'They eliminate the need for verification of AI outputs',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Future PC Paradigms',
        page: 'p. 2',
      },
      {
        q: 'How is the human problem solver’s core competency shifting in the emerging era of Natural Language Programming and autonomous AI agents?',
        a: 'From writing low-level boilerplate code to problem framing, systems architecture, prompt engineering, critical verification of AI outputs, and ethical governance.',
        exp: 'Lecture 5 (pp. 2 & 4) stresses that humans become architects and critical verifiers rather than mere manual coders.',
        opts: [
          'Memorizing machine-code binary opcodes exclusively',
          'Problem framing, systems architecture, critical evaluation of AI outputs, and ethical governance',
          'Stopping all verification because AI agents never hallucinate',
          'Returning to paper ledgers and typewriters',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Future PC Paradigms',
        page: 'pp. 2, 4',
      },
      {
        q: 'What is a "Digital Twin" in hybrid edge-cloud computing?',
        a: 'A live virtual replica of a physical asset, factory, smart campus, or power grid updated with real-time IoT telemetry to simulate performance and predict failures.',
        exp: 'Digital twins combine real-time IoT sensor streams with virtual modeling to detect equipment faults before breakdowns occur.',
        opts: [
          'A second physical laptop kept in storage',
          'A live virtual replica of a physical system updated with real-time IoT telemetry to predict failures',
          'A duplicate spreadsheet saved on a flash drive',
          'Two monitors attached to one desktop',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Future PC Paradigms',
        page: 'p. 2',
      },
      {
        q: 'Which cloud quantum SDK is mentioned in Lecture 5 as letting PCs act as classical front-ends for quantum co-processors?',
        a: 'Qiskit.',
        exp: 'PCs formulate optimization, cryptography, and materials-science problems for quantum co-processors via cloud quantum SDKs such as Qiskit.',
        opts: ['Power Query', 'Qiskit', 'Zotero', 'WinRAR'],
        correct: 1,
        diff: 'hard',
        type: 'definition',
        subtopic: 'Quantum-Classical Hybrid',
        page: 'p. 3',
      },
      {
        q: 'What is "Automation Complacency" in PC-based and AI-assisted problem solving?',
        a: 'Blindly trusting spreadsheet outputs, statistical models, or generative AI responses without sanity-checking assumptions or verifying calculations independently.',
        exp: 'Blind trust in automated outputs or AI hallucinations can cause severe financial or engineering errors.',
        opts: [
          'Using keyboard shortcuts to save time',
          'Blindly trusting automated or AI outputs without independent sanity checks and verification',
          'Running automated nightly backups',
          'Scheduling cron jobs for log parsing',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Ethics & Best Practices',
        page: 'p. 3',
      },
      {
        q: 'Which set of defensive practices does Lecture 5 recommend to protect sensitive PC assets from ransomware and data loss?',
        a: 'Encrypted storage, multi-factor authentication (MFA), regular software patching, and automated 3-2-1 backups.',
        exp: 'Combining encryption, MFA, timely patches, and 3-2-1 backups builds resilient cybersecurity hygiene.',
        opts: [
          'Disabling passwords and keeping only one local copy',
          'Encrypted storage, multi-factor authentication (MFA), regular patching, and automated 3-2-1 backups',
          'Sharing admin accounts across all students',
          'Turning off all software updates permanently',
        ],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'Cybersecurity Best Practices',
        page: 'p. 3',
      },
      {
        q: 'Which pair of software tools is used for engineering 3D prototyping and stress, thermal, or fluid-dynamics simulations?',
        a: 'AutoCAD / SolidWorks and ANSYS (alongside MATLAB Simulink).',
        exp: 'CAD and simulation suites let engineers test mechanical, electrical, and civil designs virtually before physical fabrication.',
        opts: [
          'MS Word and Google Docs',
          'AutoCAD, SolidWorks, and ANSYS',
          'Power BI and Google Sheets',
          'Obsidian and Zotero',
        ],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'PC Toolkits',
        page: 'p. 2',
      },
      {
        q: 'Dividing the task of organizing a university-wide conference into budgeting, venue logistics, speaker scheduling, and registration tracking illustrates which Computational Thinking pillar?',
        a: 'Decomposition.',
        exp: 'Decomposition splits a complex, daunting challenge into smaller, discrete, manageable sub-tasks.',
        opts: ['Decomposition', 'Abstraction', 'Pattern Recognition', 'Verification'],
        correct: 0,
        diff: 'easy',
        type: 'scenario',
        subtopic: 'Computational Thinking',
        page: 'p. 1',
      },
      {
        q: 'Which present-day tools automate repetitive OS tasks such as batch file renaming, system backups, and log parsing?',
        a: 'Command-Line & Task Automation Tools such as Bash, PowerShell, and Cron / Task Scheduler.',
        exp: 'Lecture 5 (p. 2) highlights Bash, PowerShell, and Cron/Task Scheduler for hands-free task automation.',
        opts: [
          'Bash, PowerShell, and Cron / Task Scheduler',
          'Canva and GIMP',
          'Keynote and Google Slides',
          'Zotero and LaTeX',
        ],
        correct: 0,
        diff: 'medium',
        type: 'application',
        subtopic: 'PC Toolkits',
        page: 'p. 2',
      },
    ],
  },

  // ===========================================================================
  // LECTURE 6: COMPUTER APPLICATION AREAS AND TECHNOLOGICAL TRENDS
  // ===========================================================================
  {
    lectureNumber: 6,
    lectureTitle: 'Lecture 6: Computer Application Areas and Technological Trends',
    docTitle: 'Lecture 6 — Computer Application Areas and Technological Trends',
    fileName: 'Lecture_6_Computer_Application_Areas_and_Technological_Trends.pdf',
    pageCount: 4,
    estimatedFileSize: 942080,
    extractionNotes: 'Official Lecture 6 notes covering major computer application sectors (ERP, LMS, EHR, CAD/CAM, GIS, HPC) and technological trends (AI, Cloud/Edge, IoT, 5G, Zero-Trust, Blockchain, XR, Quantum, Green IT).',
    slug: 'applications-tech-trends',
    topicTitle: 'Applications & Tech Trends',
    subtopic: 'Sectoral Computing & Emerging Paradigms',
    description:
      'Enterprise ERP/FinTech, Education LMS, Healthcare EHR/Imaging, Manufacturing CAD/CAM/SCADA, Cloud/Edge, IoT, Zero-Trust, Blockchain, XR, Quantum, and Green Computing.',
    accentColor: '#FACC15',
    illustrationKey: 'network',
    estimatedMinutes: 8,
    isNew: true,
    chunks: [
      {
        subtopic: 'Major Computer Application Areas',
        heading: 'Ubiquitous Computing & Six Sectoral Application Domains',
        sourcePage: 'pp. 1–2, 4',
        content:
          'Modern computing is ubiquitous (pervasive), powering nearly every economic sector. (1) Business, Enterprise & Finance: Enterprise Resource Planning (ERP — e.g., SAP, Oracle NetSuite, Odoo unifying accounting, procurement, inventory, HR, and supply chain in one real-time database); FinTech (ATMs, core banking, Electronic Funds Transfer / EFT, algorithmic trading, mobile payments, automated credit scoring); E-Commerce & Digital Retail (Customer Relationship Management / CRM, Point-of-Sale / POS terminals, recommendation engines). (2) Education & Academic Research: Learning Management Systems (LMS — Moodle, Canvas, Google Classroom), Computer-Aided Learning (CAL) & virtual labs, and Academic Integrity / Digital Repositories (Turnitin, digital libraries). (3) Healthcare & Biomedical Sciences: Electronic Health Records (EHR — centralized digital patient charts reducing clinical errors), Medical Imaging & Diagnostics (CT, MRI, ultrasound using high-speed DSP and image reconstruction), Telemedicine & Robotic Surgery (da Vinci Surgical System for minimally invasive precision). (4) Engineering, Manufacturing & Industrial Automation: CAD (2D/3D drafting — AutoCAD, SolidWorks), CAM (translating designs into machine tool instructions), CAE (stress, thermal, fluid simulations), plus Industrial Robotics & Process Control via PLCs (Programmable Logic Controllers) and SCADA (Supervisory Control and Data Acquisition). (5) Government & Public Administration: E-Governance (tax filing, National ID, e-voting, payroll), Public Safety & Weather Forecasting (Geographic Information Systems / GIS for urban planning, biometric databases, air-traffic control). (6) Science, Communication & Entertainment: High-Performance Computing (HPC) clusters for climate, molecular dynamics, and genomics; Media & Telecom (streaming, 3D CGI, multiplayer engines, VoIP, satellite networks).',
        definitions: [
          { term: 'ERP (Enterprise Resource Planning)', definition: 'Integrated software suite (SAP, Oracle NetSuite, Odoo) unifying accounting, procurement, inventory, HR, and supply chain in a real-time database.' },
          { term: 'EHR (Electronic Health Record)', definition: 'Centralized digital patient chart storing medical histories, prescriptions, allergies, and lab results to reduce clinical errors.' },
          { term: 'CAD / CAM / CAE', definition: 'Computer-Aided Design (drafting), Computer-Aided Manufacturing (machine tool instructions), and Computer-Aided Engineering (simulations).' },
          { term: 'SCADA & PLCs', definition: 'Supervisory Control and Data Acquisition systems and Programmable Logic Controllers used in industrial process automation.' },
        ],
      },
      {
        subtopic: 'Contemporary Technological Trends',
        heading: 'AI, Cloud/Edge, IoT, 5G/LEO, Zero-Trust, Blockchain, XR, Quantum & Green IT',
        sourcePage: 'pp. 2–4',
        content:
          'Eight Contemporary Technological Trends: (1) Artificial Intelligence, ML, Deep Learning, Generative AI / LLMs, and Agentic AI (AI systems with planning, tool-use, and memory executing multi-step tasks autonomously); (2) Cloud Computing (IaaS, PaaS, SaaS) vs. Edge & Fog Computing (processing data close to sensors/gateways/smart vehicles to cut latency, conserve bandwidth, and enable real-time responsiveness); (3) Internet of Things (IoT / IoMT) & Cyber-Physical Systems with Digital Twins; (4) Next-Generation Connectivity — 5G Ultra-Reliable Low-Latency Communication (URLLC) delivering multi-gigabit speeds and millisecond latency for autonomous vehicles and remote surgery, plus Low-Earth Orbit (LEO) Satellite Broadband bridging rural connectivity gaps; (5) Cybersecurity & Zero-Trust Architecture — replaces perimeter defense with continuous verification ("never trust, always verify"), strict identity authentication, micro-segmentation, and least-privilege access alongside AI-Driven Threat Intelligence; (6) Blockchain & Decentralized Ledger Technologies (DLT) — immutable, cryptographically linked distributed databases supporting supply-chain provenance, smart contracts, tamper-evident academic credentials, and land registry; (7) Extended Reality (XR) — VR (fully synthetic environment), AR (overlays digital info onto the physical world), Mixed Reality (blends both); (8) Quantum Computing (leverages qubits, superposition, and entanglement for molecular simulation, cryptography, and combinatorial optimization) and Green (Sustainable) Computing (energy-efficient silicon, liquid-cooled data centers, carbon-aware scheduling, and e-waste recycling).',
        definitions: [
          { term: 'Edge / Fog Computing', definition: 'Processing data close to the physical source (sensors, gateways, vehicles) to reduce latency and conserve bandwidth.' },
          { term: 'Zero-Trust Security Model', definition: 'Cybersecurity architecture based on "never trust, always verify" using continuous verification, micro-segmentation, and least-privilege access.' },
          { term: '5G URLLC', definition: 'Ultra-Reliable Low-Latency Communication delivering millisecond latency for autonomous vehicles and remote surgery.' },
          { term: 'Qubit', definition: 'Quantum computing unit exploiting superposition and entanglement to tackle problems intractable for classical bits.' },
        ],
      },
      {
        subtopic: 'Societal, Ethical & Infrastructural Challenges',
        heading: 'Digital Divide, Privacy (NDPA/GDPR), Algorithmic Bias, Reskilling & Energy',
        sourcePage: 'p. 3',
        content:
          'Key Societal, Ethical, and Infrastructural Challenges of modern computing: The Digital Divide (unequal access to reliable electricity, broadband connectivity, and digital literacy creating urban-rural and international disparities); Data Privacy and Surveillance (pervasive data collection raising consent, profiling, and regulatory compliance issues under data protection laws such as NDPA and GDPR); Algorithmic Bias and Accountability (ML models trained on skewed historical data perpetuating discrimination in hiring, lending, healthcare, and law enforcement); Workforce Displacement and Reskilling (automation requiring continuous curriculum reform and lifelong technical upskilling); and Energy Consumption and Sustainability (large AI model training and hyperscale data centers consuming vast electricity and water, requiring Green IT practices).',
        definitions: [
          { term: 'Digital Divide', definition: 'Disparities caused by unequal access to reliable electricity, broadband internet, and digital literacy.' },
          { term: 'NDPA / GDPR', definition: 'Data protection regulations governing user consent, data privacy, and organizational accountability.' },
        ],
      },
    ],
    questions: [
      {
        q: 'What is the primary role of an Enterprise Resource Planning (ERP) system such as SAP, Oracle NetSuite, or Odoo?',
        a: 'To unify core business processes—accounting, procurement, inventory, HR, and supply chain—into a single real-time database.',
        exp: 'ERP integrates internal operational functions, whereas CRM focuses specifically on customer relationships and retail engagement.',
        opts: [
          'To design 3D aircraft wings',
          'To unify accounting, procurement, inventory, HR, and supply chain into a single real-time database',
          'To perform MRI image reconstruction in hospitals',
          'To manage classroom quiz grading only',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Business & Finance',
        page: 'p. 1',
      },
      {
        q: 'How do CAD, CAM, and CAE differ in engineering and manufacturing?',
        a: 'CAD handles 2D/3D drafting, CAM translates designs into machine tool instructions, and CAE performs stress, thermal, and fluid simulations.',
        exp: 'Lecture 6 (p. 1) separates drafting (CAD), manufacturing toolpath generation (CAM), and engineering simulation (CAE).',
        opts: [
          'CAD controls payroll, CAM handles medical imaging, and CAE manages student grades',
          'CAD does 2D/3D drafting, CAM translates designs to machine tool instructions, and CAE runs stress/thermal/fluid simulations',
          'They are three brands of antivirus software',
          'All three are cloud billing models',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Manufacturing & Automation',
        page: 'p. 1',
      },
      {
        q: 'What do PLCs and SCADA systems control in modern manufacturing?',
        a: 'Industrial robotics and automated process control for repetitive, hazardous, or ultra-precise tasks.',
        exp: 'Programmable Logic Controllers (PLCs) and Supervisory Control and Data Acquisition (SCADA) automate industrial production safely and accurately.',
        opts: [
          'Student essay plagiarism checks',
          'Industrial robotics and automated manufacturing process control',
          'Social media recommendation feeds',
          'Tax filing portals for citizens',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Manufacturing & Automation',
        page: 'p. 1',
      },
      {
        q: 'How do Electronic Health Records (EHR) and medical imaging (CT/MRI) improve healthcare delivery?',
        a: 'EHR centralizes digital patient histories, prescriptions, and lab results to reduce clinical errors, while CT/MRI uses digital signal processing for accurate diagnostics.',
        exp: 'Together with telemedicine and robotic surgery (e.g., da Vinci), these systems boost diagnostic accuracy and continuity of care.',
        opts: [
          'They replace doctors completely with spreadsheets',
          'EHR centralizes patient records to cut clinical errors while CT/MRI DSP enables accurate diagnostics',
          'They are used strictly for hospital parking meters',
          'They store only billing invoices without medical histories',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Healthcare Computing',
        page: 'p. 1',
      },
      {
        q: 'Which computer system is used by governments for urban planning, spatial mapping, and resource management?',
        a: 'Geographic Information Systems (GIS).',
        exp: 'Lecture 6 (pp. 2 & 4) identifies GIS as a key government tool for urban planning and public safety.',
        opts: ['LMS', 'GIS (Geographic Information Systems)', 'POS', 'VoIP'],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Government & Public Safety',
        page: 'p. 2',
      },
      {
        q: 'Why is Edge Computing preferred over purely centralized Cloud Computing for autonomous vehicles and industrial robotics?',
        a: 'Processing data close to the physical sensors reduces latency, conserves bandwidth, and enables real-time millisecond responsiveness.',
        exp: 'Routing every sensor byte to a distant cloud server adds unacceptable delay for safety-critical real-time control.',
        opts: [
          'Edge computing never uses electricity',
          'Processing data near the physical source cuts latency, saves bandwidth, and enables real-time responsiveness',
          'Cloud servers cannot store numerical data',
          'Edge devices do not need software',
        ],
        correct: 1,
        diff: 'medium',
        type: 'conceptual',
        subtopic: 'Cloud & Edge Computing',
        page: 'p. 2',
      },
      {
        q: 'What are the three primary Cloud Computing service delivery models?',
        a: 'Infrastructure as a Service (IaaS), Platform as a Service (PaaS), and Software as a Service (SaaS).',
        exp: 'Hyperscale data centers deliver on-demand compute resources over the internet via IaaS, PaaS, and SaaS.',
        opts: [
          'CAD, CAM, and CAE',
          'IaaS, PaaS, and SaaS',
          'VR, AR, and MR',
          'ERP, CRM, and POS',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Cloud Computing',
        page: 'p. 2',
      },
      {
        q: 'What is the guiding principle of the Zero-Trust Security Model in modern cybersecurity?',
        a: '"Never trust, always verify" — enforcing continuous identity authentication, micro-segmentation, and least-privilege access.',
        exp: 'Zero-Trust replaces outdated perimeter-only defense by continuously verifying every user, device, and request.',
        opts: [
          'Trust every device automatically once inside the office Wi-Fi',
          '"Never trust, always verify" using continuous authentication, micro-segmentation, and least-privilege access',
          'Avoid using passwords to speed up login',
          'Disable network encryption for internal traffic',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Cybersecurity',
        page: 'p. 2',
      },
      {
        q: 'What distinguishes Agentic AI from standard text-generating AI tools?',
        a: 'Agentic AI systems are equipped with planning, tool-use, and memory capabilities to execute multi-step tasks autonomously across software environments.',
        exp: 'Lecture 6 (p. 2) defines Agentic AI as goal-driven systems combining planning, tool invocation, and memory.',
        opts: [
          'Agentic AI can only run offline without memory',
          'Agentic AI combines planning, tool-use, and memory to execute multi-step workflows autonomously',
          'Agentic AI only draws static pie charts',
          'Agentic AI eliminates all need for cybersecurity',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Artificial Intelligence',
        page: 'p. 2',
      },
      {
        q: 'How does Augmented Reality (AR) differ from Virtual Reality (VR) within Extended Reality (XR)?',
        a: 'VR immerses users in a fully synthetic digital environment, whereas AR overlays digital information onto the real physical world.',
        exp: 'Mixed Reality (MR) then blends both physical and digital objects interactively.',
        opts: [
          'AR blocks out the real world completely, while VR adds text labels to eyeglasses',
          'VR immerses users in a fully synthetic environment, while AR overlays digital info onto the physical world',
          'VR and AR are identical terms for 5G broadband',
          'AR only works inside submarines',
        ],
        correct: 1,
        diff: 'easy',
        type: 'conceptual',
        subtopic: 'Extended Reality (XR)',
        page: 'p. 3',
      },
      {
        q: 'Which quantum-mechanical phenomena allow quantum computers using qubits to tackle problems intractable for classical bits?',
        a: 'Superposition and entanglement.',
        exp: 'Qubits leverage superposition and entanglement for potential exponential speedups in molecular simulation, cryptography, and optimization.',
        opts: [
          'Defragmentation and caching',
          'Superposition and entanglement',
          'Micro-segmentation and tokenization',
          'Time-sharing and multiprogramming',
        ],
        correct: 1,
        diff: 'medium',
        type: 'definition',
        subtopic: 'Quantum Computing',
        page: 'p. 3',
      },
      {
        q: 'Beyond digital currencies, what enterprise and public-sector uses does Blockchain / Decentralized Ledger Technology (DLT) support?',
        a: 'Supply chain provenance tracking, smart contracts, tamper-evident academic credentials, and land registry verification.',
        exp: 'Cryptographically linked immutable ledgers remove single points of failure and intermediary bottlenecks.',
        opts: [
          '3D video game rendering and ultrasound imaging',
          'Supply chain provenance, smart contracts, tamper-evident academic credentials, and land registry verification',
          'Word processing and slide animations',
          'Local RAM de-allocation inside an OS',
        ],
        correct: 1,
        diff: 'medium',
        type: 'application',
        subtopic: 'Blockchain & DLT',
        page: 'p. 3',
      },
      {
        q: 'What is the focus of Green (Sustainable) Computing?',
        a: 'Energy-efficient processor design, liquid-cooled data centers, carbon-aware workload scheduling, and responsible e-waste recycling.',
        exp: 'Green Computing curbs the growing electrical power, water, and electronic waste footprint of AI and hyperscale cloud infrastructure.',
        opts: [
          'Using green-colored computer monitors',
          'Energy-efficient silicon, liquid-cooled/renewable data centers, carbon-aware scheduling, and e-waste recycling',
          'Running all servers at maximum power 24/7',
          'Eliminating cloud storage completely',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Green Computing',
        page: 'p. 3',
      },
      {
        q: 'How do Low-Earth Orbit (LEO) Satellite Broadband constellations help address global connectivity gaps?',
        a: 'They extend high-speed internet access to rural, maritime, and underserved regions where terrestrial cables are unavailable.',
        exp: 'LEO satellites complement 5G networks by bringing broadband connectivity to hard-to-reach geographic areas.',
        opts: [
          'They replace local CPU registers inside laptops',
          'They extend high-speed internet access to rural, maritime, and underserved regions',
          'They print physical academic transcripts',
          'They eliminate the need for data privacy laws',
        ],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'Next-Gen Connectivity',
        page: 'p. 2',
      },
      {
        q: 'Which platforms are cited in Lecture 6 as examples of Learning Management Systems (LMS) in Education?',
        a: 'Moodle, Canvas, and Google Classroom.',
        exp: 'LMS platforms facilitate course delivery, assignment submission, automated grading, and virtual collaboration.',
        opts: [
          'SAP, Odoo, and Oracle NetSuite',
          'Moodle, Canvas, and Google Classroom',
          'AutoCAD, SolidWorks, and ANSYS',
          'FreeRTOS, VxWorks, and QNX',
        ],
        correct: 1,
        diff: 'easy',
        type: 'application',
        subtopic: 'Education Computing',
        page: 'p. 1',
      },
      {
        q: 'What is meant by the "Digital Divide" as a societal challenge in computing?',
        a: 'Unequal access to reliable electricity, broadband connectivity, and digital literacy creating disparities between urban/rural communities and developing nations.',
        exp: 'Lecture 6 (p. 3) identifies the Digital Divide alongside privacy (NDPA/GDPR), algorithmic bias, workforce reskilling, and energy consumption.',
        opts: [
          'Dividing a hard drive into two partitions',
          'Unequal access to reliable electricity, broadband connectivity, and digital literacy across communities',
          'Splitting a flowchart onto two separate pages',
          'Separating System Software from Application Software',
        ],
        correct: 1,
        diff: 'easy',
        type: 'definition',
        subtopic: 'Societal & Ethical Challenges',
        page: 'p. 3',
      },
    ],
  },
];

export async function ensureSeeded(): Promise<number> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

export async function resetAndSeedOfficialCurriculum(): Promise<{
  courseId: number;
  documentsInserted: number;
  topicsInserted: number;
  chunksInserted: number;
  questionsInserted: number;
}> {
  seedPromise = null;

  // Clear dependent tables first, preserving user accounts & platform settings
  await db.delete(userFlashcardProgress);
  await db.delete(flashcardCollections);
  await db.delete(cbtSessions);
  await db.delete(gameRooms);
  await db.delete(questions);
  await db.delete(knowledgeChunks);
  await db.delete(topics);
  await db.delete(lectures);
  await db.delete(courseDocuments);

  const courseId = await runSeed();

  const [docCount] = await db.select({ total: count() }).from(courseDocuments).where(eq(courseDocuments.courseId, courseId));
  const [topicCount] = await db.select({ total: count() }).from(topics).where(eq(topics.courseId, courseId));
  const [chunkCount] = await db.select({ total: count() }).from(knowledgeChunks).where(eq(knowledgeChunks.courseId, courseId));
  const [qCount] = await db.select({ total: count() }).from(questions).where(eq(questions.courseId, courseId));

  return {
    courseId,
    documentsInserted: Number(docCount?.total ?? 0),
    topicsInserted: Number(topicCount?.total ?? 0),
    chunksInserted: Number(chunkCount?.total ?? 0),
    questionsInserted: Number(qCount?.total ?? 0),
  };
}

async function runSeed(): Promise<number> {
  const existing = await db.select().from(courses).where(eq(courses.code, 'CSC 103')).limit(1);
  let courseId: number;

  if (existing.length > 0) {
    courseId = existing[0].id;
    // Ensure course description reflects the official uploaded curriculum
    await db
      .update(courses)
      .set({
        title: 'Introduction to Computer Science & Computing',
        description:
          'Official CSC 103 curriculum grounded in uploaded lecturer PDF notes: History & Generations, Flowcharts & Algorithms, Computer Software & Operating Systems, Personal Computers as Problem-Solving Tools, and Computer Application Areas & Technological Trends.',
      })
      .where(eq(courses.id, courseId));

    const [{ total }] = await db.select({ total: count() }).from(questions).where(eq(questions.courseId, courseId));
    const [{ docTotal }] = await db
      .select({ docTotal: count() })
      .from(courseDocuments)
      .where(eq(courseDocuments.courseId, courseId));

    if (total > 0 && docTotal > 0) {
      return courseId;
    }
  } else {
    const inserted = await db
      .insert(courses)
      .values({
        code: 'CSC 103',
        title: 'Introduction to Computer Science & Computing',
        description:
          'Official CSC 103 curriculum grounded in uploaded lecturer PDF notes: History & Generations, Flowcharts & Algorithms, Computer Software & Operating Systems, Personal Computers as Problem-Solving Tools, and Computer Application Areas & Technological Trends.',
        isActive: true,
      })
      .returning();
    courseId = inserted[0].id;
  }

  for (const def of OFFICIAL_CURRICULUM_DOCS) {
    const fullExtractedText = def.chunks
      .map((c) => `=== ${c.heading} (${c.sourcePage}) ===\n${c.content}`)
      .join('\n\n');
    const fileHash = crypto
      .createHash('sha256')
      .update(`csc103-official-v1:${def.fileName}:${fullExtractedText}`)
      .digest('hex');

    const [docRow] = await db
      .insert(courseDocuments)
      .values({
        courseId,
        title: def.docTitle,
        fileName: def.fileName,
        fileHash,
        storagePath: `official-curriculum/${def.fileName}`,
        mimeType: 'application/pdf',
        fileSize: def.estimatedFileSize,
        status: 'approved',
        extractedText: fullExtractedText,
        extractionNotes: def.extractionNotes,
        pageCount: def.pageCount,
        isApproved: true,
      })
      .onConflictDoUpdate({
        target: [courseDocuments.courseId, courseDocuments.fileHash],
        set: {
          title: def.docTitle,
          status: 'approved',
          isApproved: true,
          extractedText: fullExtractedText,
          pageCount: def.pageCount,
          updatedAt: new Date(),
        },
      })
      .returning();

    const [lec] = await db
      .insert(lectures)
      .values({
        courseId,
        documentId: docRow.id,
        lectureNumber: def.lectureNumber,
        title: def.lectureTitle,
        description: def.description,
        sourceOrigin: 'uploaded_pdf',
      })
      .returning();

    const [top] = await db
      .insert(topics)
      .values({
        courseId,
        lectureId: lec.id,
        slug: def.slug,
        title: def.topicTitle,
        subtopic: def.subtopic,
        description: def.description,
        accentColor: def.accentColor,
        illustrationKey: def.illustrationKey,
        estimatedMinutes: def.estimatedMinutes,
        isNew: def.isNew,
      })
      .onConflictDoUpdate({
        target: [topics.courseId, topics.slug],
        set: {
          title: def.topicTitle,
          subtopic: def.subtopic,
          description: def.description,
          lectureId: lec.id,
        },
      })
      .returning();

    for (const chunk of def.chunks) {
      await db.insert(knowledgeChunks).values({
        courseId,
        documentId: docRow.id,
        lectureId: lec.id,
        topicId: top.id,
        subtopic: chunk.subtopic,
        heading: chunk.heading,
        content: chunk.content,
        definitionsJson: chunk.definitions,
        sourcePage: chunk.sourcePage,
        needsReview: false,
      });
    }

    for (const q of def.questions) {
      await db.insert(questions).values({
        courseId,
        topicId: top.id,
        subtopic: q.subtopic,
        lectureRef: `Lecture ${def.lectureNumber}`,
        sourceDocument: def.fileName,
        sourcePage: q.page,
        questionText: q.q,
        answerText: q.a,
        explanation: q.exp,
        optionsJson: q.opts,
        correctOptionIndex: q.correct,
        difficulty: q.diff,
        questionType: q.type,
        creationMethod: 'curated',
        approvalStatus: 'approved',
        similarityHash: computeSimilarityHash(q.q),
      });
    }
  }

  // Default platform settings (never stores secrets)
  await db
    .insert(platformSettings)
    .values({
      key: 'ai_providers',
      valueJson: {
        priority: ['gemini', 'openrouter', 'groq'],
        models: {
          gemini: 'gemini-4-hydrogen',
          openrouter: 'google/gemini-2.5-flash',
          groq: 'llama-3.3-70b-versatile',
        },
        maxBatchSize: 20,
        dailyGenerationLimit: 500,
      },
    })
    .onConflictDoNothing();

  await db
    .insert(platformSettings)
    .values({
      key: 'platform_limits',
      valueJson: {
        maxRoomParticipants: 30,
        maxGroupCbtParticipants: 50,
        defaultFixedQuestionCount: 20,
        defaultCbtDurationMinutes: 15,
      },
    })
    .onConflictDoNothing();

  return courseId;
}
