import { GoogleGenAI } from '@google/genai';
import type { Citation, CodeChunk, RetrievedChunk } from '../../src/types.ts';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function formatChunkForEmbedding(chunk: CodeChunk): string {
  return [
    `File: ${chunk.filePath}:${chunk.startLine}-${chunk.endLine}`,
    `Symbol: ${chunk.symbolName} (${chunk.symbolKind})`,
    chunk.headerContext ? `Context: ${chunk.headerContext}` : '',
    chunk.content.slice(0, 2800),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Generates dense embeddings for a batch of text strings via gemini-embedding-2.
 * Returns null vectors cleanly on quota/network errors while returning the error message.
 */
export async function embedTexts(
  texts: string[]
): Promise<{ vectors: number[][]; error?: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { vectors: [], error: 'GEMINI_API_KEY is not configured on the server.' };
  }
  if (texts.length === 0) {
    return { vectors: [] };
  }

  const vectors: number[][] = [];
  const batchSize = 16;

  try {
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const response = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: batch,
      });

      const embeddings = response.embeddings ?? [];
      for (const emb of embeddings) {
        if (Array.isArray(emb.values) && emb.values.length > 0) {
          vectors.push(emb.values);
        } else {
          vectors.push([]);
        }
      }
    }
    return { vectors };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Embedding request failed';
    return { vectors: [], error: message };
  }
}

export async function embedSingleQuery(query: string): Promise<number[] | null> {
  const res = await embedTexts([query]);
  if (res.vectors.length === 1 && res.vectors[0].length > 0) {
    return res.vectors[0];
  }
  return null;
}

const CITATION_REGEX = /\[([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?\]/g;

function extractAndVerifyCitations(
  answerText: string,
  retrieved: RetrievedChunk[]
): Citation[] {
  const byFile = new Map<string, CodeChunk[]>();
  for (const r of retrieved) {
    const list = byFile.get(r.chunk.filePath) ?? [];
    list.push(r.chunk);
    byFile.set(r.chunk.filePath, list);
  }

  const seen = new Set<string>();
  const citations: Citation[] = [];
  let match: RegExpExecArray | null;

  CITATION_REGEX.lastIndex = 0;
  while ((match = CITATION_REGEX.exec(answerText)) !== null) {
    const filePath = match[1];
    const startLine = Number.parseInt(match[2], 10);
    const endLine = match[3] ? Number.parseInt(match[3], 10) : startLine;
    const key = `${filePath}:${startLine}-${endLine}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const fileChunks = byFile.get(filePath) ?? [];
    const matchingChunk = fileChunks.find(
      (c) => startLine <= c.endLine + 2 && endLine >= c.startLine - 2
    );

    citations.push({
      id: key,
      filePath,
      startLine,
      endLine,
      symbolName: matchingChunk?.symbolName,
      verified: Boolean(matchingChunk),
      chunkId: matchingChunk?.id,
    });
  }

  return citations;
}

export async function synthesizeGroundedAnswer(params: {
  repoName: string;
  question: string;
  retrieved: RetrievedChunk[];
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  graphContext?: string;
}): Promise<{ answer: string; citations: Citation[]; notFound: boolean }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to synthesize answers.'
    );
  }

  const { repoName, question, retrieved, history = [], graphContext } = params;

  const contextBlocks = retrieved.map((r, idx) => {
    const c = r.chunk;
    const numberedLines = c.content
      .split('\n')
      .map((line, lineOffset) => `${c.startLine + lineOffset} | ${line}`)
      .join('\n');
    const origin =
      r.source === 'expanded'
        ? `Expanded via import/reference from ${r.expandedFrom ?? 'related chunk'}`
        : `Retrieved via ${r.source}`;
    return [
      `### Context ${idx + 1}: ${c.filePath}:${c.startLine}-${c.endLine}`,
      `Symbol: ${c.symbolName} (${c.symbolKind}) | ${origin}`,
      '```' + (c.language || ''),
      numberedLines,
      '```',
    ].join('\n');
  });

  const systemInstruction = [
    `You are a senior software engineer answering questions about the repository "${repoName}".`,
    `Answer strictly and exclusively from the provided Context blocks and Repository Graph Telemetry (if provided). Never invent files, functions, environment variables, contributors, advisories, or line numbers that are not explicitly shown.`,
    `CITATION RULES (MANDATORY):`,
    `- Cite every factual claim inline using the exact format [path/to/file.ext:startLine-endLine] matching the numbered lines shown in the context.`,
    `- Mention exact symbol names (functions, classes, methods, config keys, env vars) in backticks right beside their citations, e.g. \`refreshAccessToken()\` [src/auth/tokenService.ts:62-112].`,
    `- Keep answers crisp, structured, and technical. Use short headings or numbered steps when explaining multi-step control flow, blast radius, or ownership across files.`,
    `- Do NOT output a disclaimer unless the answer is genuinely missing from the context.`,
    `MISSING CONTEXT FALLBACK (MANDATORY):`,
    `- If the provided Context blocks and telemetry do not contain enough evidence to answer the question accurately, respond with a clear statement beginning with: "Not found in the indexed files for ${repoName}." followed by one brief sentence naming which related files or topics were checked.`,
  ].join('\n');

  const recentHistory = history
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 600)}`)
    .join('\n');

  const prompt = [
    recentHistory ? `Recent conversation (for follow-up resolution only):\n${recentHistory}\n` : '',
    graphContext ? `Repository Graph, Ownership & Security Telemetry:\n${graphContext}\n` : '',
    `Retrieved Repository Context:\n\n${contextBlocks.join('\n\n') || '(No matching chunks retrieved.)'}\n`,
    `Developer Question:\n${question}`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
  });

  const answer = (interaction.output_text ?? '').trim();
  if (!answer) {
    throw new Error('Model returned an empty response. Please try rephrasing the question.');
  }

  const citations = extractAndVerifyCitations(answer, retrieved);
  const notFound = /not found in the indexed files/i.test(answer);

  return { answer, citations, notFound };
}
