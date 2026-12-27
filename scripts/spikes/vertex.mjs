// Checks streaming parallel tool calls + thought signatures, grounding, PDF extraction and images.
import { GoogleGenAI, Type } from '@google/genai';
import PDFDocument from 'pdfkit';

const ai = new GoogleGenAI({
  vertexai: true,
  project: process.env.GOOGLE_CLOUD_PROJECT,
  location: process.env.GOOGLE_CLOUD_LOCATION ?? 'global',
});
const args = process.argv.slice(2);
const textModels = args.length
  ? args
  : [process.env.VERTEX_MODEL_MAIN, process.env.VERTEX_MODEL_FAST].filter(Boolean);
const imageModels = args.length ? [] : [process.env.VERTEX_MODEL_IMAGE].filter(Boolean);

const place = {
  type: Type.OBJECT,
  properties: { query: { type: Type.STRING } },
  required: ['query'],
};
const tools = [
  {
    functionDeclarations: [
      { name: 'search_flights', description: 'Search flights', parameters: place },
      { name: 'search_places', description: 'Search places', parameters: place },
    ],
  },
];

async function toolLoop(model) {
  const contents = [
    {
      role: 'user',
      parts: [
        {
          text: 'Plan 1 day in Bali from Jakarta. First call search_flights once AND search_places twice (temple, coffee) in parallel, then answer in one sentence.',
        },
      ],
    },
  ];
  const t0 = performance.now();
  let first = 0;
  const parts = [];
  for await (const chunk of await ai.models.generateContentStream({
    model,
    contents,
    config: { tools },
  })) {
    first ||= performance.now() - t0;
    parts.push(...(chunk.candidates?.[0]?.content?.parts ?? []));
  }
  const calls = parts.filter((p) => p.functionCall);
  const signatures = parts.filter((p) => p.thoughtSignature).length;
  contents.push(
    { role: 'model', parts },
    {
      role: 'user',
      parts: calls.map((p) => ({
        functionResponse: {
          id: p.functionCall.id,
          name: p.functionCall.name,
          response: { result: 'ok: sample' },
        },
      })),
    },
  );
  const second = await ai.models.generateContent({ model, contents, config: { tools } });
  return `calls=${calls.length} signatures=${signatures} firstChunk=${first | 0}ms total=${(performance.now() - t0) | 0}ms secondTurn=${second.text ? 'ok' : 'no-text'}`;
}

async function grounding(model) {
  const r = await ai.models.generateContent({
    model,
    contents: 'Is Uluwatu temple in Bali open to visitors this month? One sentence.',
    config: { tools: [{ googleSearch: {} }] },
  });
  const g = r.candidates?.[0]?.groundingMetadata;
  return `chunks=${g?.groundingChunks?.length ?? 0} searchSuggestions=${Boolean(g?.searchEntryPoint?.renderedContent)}`;
}

function samplePdf() {
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const out = [];
    doc.on('data', (d) => out.push(d)).on('end', () => resolve(Buffer.concat(out)));
    doc.text(
      'SAMPLE BOOKING - NOT A REAL TICKET\nExample Air\nBooking code: ABC123\nPassenger: Sample Person, passport X0000000',
    );
    doc.text('Outbound XA 101 CGK 12 Feb 2027 08:10 -> DPS 12 Feb 2027 11:05');
    doc.addPage().text('Return XA 102 DPS 15 Feb 2027 18:30 -> CGK 15 Feb 2027 19:20');
    doc.text('Total for 2 passengers: IDR 3.450.000. Payment status: PAID');
    doc.end();
  });
}

async function extraction(model, pdf) {
  const str = { type: Type.STRING };
  const t0 = performance.now();
  const r = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'application/pdf', data: pdf.toString('base64') } },
          {
            text: 'Extract bookings. A round trip is one booking with two segments and one total. Omit passport and ID numbers.',
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          bookings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                total: { type: Type.INTEGER },
                currency: str,
                paymentStatus: {
                  type: Type.STRING,
                  enum: ['paid', 'booked_pay_later', 'unpaid', 'unknown'],
                },
                segments: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      from: str,
                      to: str,
                      departLocal: str,
                      sourcePage: { type: Type.INTEGER },
                    },
                    required: ['from', 'to', 'departLocal', 'sourcePage'],
                  },
                },
              },
              required: ['total', 'currency', 'paymentStatus', 'segments'],
            },
          },
        },
        required: ['bookings'],
      },
    },
  });
  const { bookings } = JSON.parse(r.text);
  const b = bookings[0];
  const ok =
    bookings.length === 1 &&
    b.total === 3450000 &&
    b.segments.length === 2 &&
    b.paymentStatus === 'paid' &&
    b.segments[0].sourcePage === 1 &&
    b.segments[1].sourcePage === 2 &&
    !r.text.includes('X0000000');
  return `correct=${ok} ${(performance.now() - t0) | 0}ms`;
}

async function image(model) {
  const t0 = performance.now();
  const r = await ai.models.generateContent({
    model,
    contents: 'Flat editorial illustration of a generic coffee stall at sunrise, no text.',
    config: { responseModalities: ['IMAGE'] },
  });
  const img = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  return `image=${Boolean(img)} ${img?.inlineData?.mimeType ?? ''} ${(performance.now() - t0) | 0}ms`;
}

const report = async (label, run) => {
  try {
    console.log(`${label}: ${await run()}`);
  } catch (e) {
    console.log(`${label}: FAIL ${String(e.message).slice(0, 160)}`);
  }
};
const pdf = await samplePdf();
await Promise.all([
  ...textModels.flatMap((m) => [
    report(`${m} tools`, () => toolLoop(m)),
    report(`${m} grounding`, () => grounding(m)),
    report(`${m} pdf`, () => extraction(m, pdf)),
  ]),
  ...imageModels.map((m) => report(`${m} image`, () => image(m))),
]);
