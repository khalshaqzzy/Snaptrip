// The invented world that both versions of Koper work in. Only the model is real. Places, hours,
// fares and pages are written by hand; coordinates are public facts, rounded.
export type Hours = 'always' | { open: string; close: string; closed?: number[] };
export interface Place {
  name: string;
  at: [lat: number, lng: number];
  hours?: Hours;
}
export interface Page {
  title: string;
  url: string;
  text: string;
}
export interface Fares {
  /** For one person, there and back. */
  each: number;
  out: [departs: string, arrives: string];
  back: [departs: string, arrives: string];
  carrier: string;
}
export interface WorldSpec {
  places: Place[];
  pages: Page[];
  /** By "FROM-TO"; other pairs get a price by distance. */
  fares?: Record<string, Fares[]>;
}

type At = [number, number];
/** Null: Google knows the place and not when it is open, as it often is outside of this world. */
type Spot = { name: string; at: At; hours: Hours | null };
/** Where cities and quarters are, so that a place nobody wrote down still lies where it should. */
const AREAS: Record<string, At> = {
  bali: [-8.65, 115.2],
  ubud: [-8.507, 115.263],
  seminyak: [-8.691, 115.168],
  canggu: [-8.65, 115.138],
  sanur: [-8.69, 115.262],
  uluwatu: [-8.829, 115.085],
  jimbaran: [-8.79, 115.16],
  kuta: [-8.72, 115.17],
  'nusa dua': [-8.8, 115.23],
  munduk: [-8.267, 115.07],
  bedugul: [-8.275, 115.166],
  kintamani: [-8.24, 115.33],
  amed: [-8.336, 115.65],
  sidemen: [-8.47, 115.45],
  'nusa penida': [-8.727, 115.544],
  denpasar: [-8.67, 115.21],
  lombok: [-8.65, 116.32],
  senggigi: [-8.49, 116.05],
  'gili air': [-8.358, 116.082],
  yogyakarta: [-7.795, 110.369],
  jogja: [-7.795, 110.369],
  prawirotaman: [-7.819, 110.373],
  kotagede: [-7.829, 110.4],
  kaliurang: [-7.597, 110.425],
  magelang: [-7.6, 110.21],
  borobudur: [-7.608, 110.204],
  solo: [-7.569, 110.829],
  surakarta: [-7.569, 110.829],
  imogiri: [-7.92, 110.39],
  bandung: [-6.917, 107.619],
  lembang: [-6.812, 107.617],
  ciwidey: [-7.14, 107.39],
  malang: [-7.977, 112.634],
  batu: [-7.871, 112.524],
  bromo: [-7.942, 112.953],
  banyuwangi: [-8.219, 114.369],
  semarang: [-6.99, 110.42],
  jakarta: [-6.2, 106.82],
  belitung: [-2.74, 107.63],
  'tanjung kelayang': [-2.556, 107.67],
  tokyo: [35.68, 139.76],
  asakusa: [35.712, 139.797],
  shinjuku: [35.69, 139.7],
  shibuya: [35.659, 139.7],
  kyoto: [35.01, 135.768],
  gion: [35.003, 135.775],
  arashiyama: [35.013, 135.674],
  higashiyama: [34.997, 135.781],
  uji: [34.884, 135.8],
  osaka: [34.69, 135.5],
  namba: [34.666, 135.501],
  umeda: [34.703, 135.496],
  sakai: [34.573, 135.483],
  minoh: [34.854, 135.472],
  nara: [34.685, 135.805],
  kobe: [34.69, 135.195],
  hakone: [35.233, 139.107],
  kanazawa: [36.561, 136.656],
  hiroshima: [34.385, 132.455],
  himeji: [34.839, 134.694],
  nikko: [36.75, 139.6],
  kamakura: [35.319, 139.55],
  takayama: [36.14, 137.25],
  seoul: [37.566, 126.978],
  jongno: [37.573, 126.979],
  hongdae: [37.556, 126.924],
  seongsu: [37.544, 127.056],
  gangnam: [37.498, 127.028],
  itaewon: [37.534, 126.994],
  mapo: [37.55, 126.92],
  suwon: [37.263, 127.029],
  hanoi: [21.03, 105.85],
  'old quarter': [21.035, 105.85],
  'tay ho': [21.066, 105.82],
  'ba dinh': [21.036, 105.834],
  'ha long': [20.95, 107.07],
  'ninh binh': [20.25, 105.975],
  'bat trang': [20.977, 105.913],
  bangkok: [13.756, 100.502],
  ayutthaya: [14.353, 100.568],
  'chiang mai': [18.788, 98.985],
  'chiang rai': [19.91, 99.84],
  pai: [19.359, 98.44],
  krabi: [8.086, 98.906],
  'ao nang': [8.033, 98.823],
  'koh lanta': [7.62, 99.04],
  phuket: [7.89, 98.39],
  'koh yao noi': [8.11, 98.6],
  'mae rim': [18.91, 98.94],
  singapore: [1.29, 103.85],
  'kuala lumpur': [3.14, 101.69],
  penang: [5.414, 100.329],
};
const CITY_TYPES = ['political', 'locality'];
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const holds = (text: string, words: string) => ` ${text} `.includes(` ${words} `);
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const placeId = (name: string) => `w-${fold(name).replaceAll(' ', '-')}`;

const km = ([a, b]: At, [c, d]: At) => {
  const rad = Math.PI / 180;
  const x = (d - b) * rad * Math.cos(((a + c) / 2) * rad);
  return Math.hypot(x, (c - a) * rad) * 6371;
};

function periods(hours: Hours): unknown[] {
  if (hours === 'always') return [{ open: { day: 0, hour: 0, minute: 0 } }];
  const at = (day: number, time: string) => {
    const [hour, minute] = time.split(':').map(Number);
    return { day, hour, minute };
  };
  return [0, 1, 2, 3, 4, 5, 6]
    .filter((day) => !hours.closed?.includes(day))
    .map((day) => ({
      open: at(day, hours.open),
      close: at(hours.close > hours.open ? day : (day + 1) % 7, hours.close),
    }));
}

const usual = (name: string): Hours =>
  /museum|galer|gallery|palace|castle|exhibition/i.test(name)
    ? { open: '09:00', close: '17:00' }
    : /beach|pantai|street|bridge|park|river|walk|lake|quarter|square|alun/i.test(name)
      ? 'always'
      : /market|pasar/i.test(name)
        ? { open: '06:00', close: '22:00' }
        : { open: '08:00', close: '22:00' };

const json = (body: unknown, status = 200) => Response.json(body, { status });

export interface ModelCall {
  at: number;
  ms: number;
  /** False when the tools were switched off, so the model had to answer. */
  mayCall: boolean;
  research: boolean;
  status: number;
  input: number;
  cached: number;
  output: number;
  finish: string | null;
  /** What came back from the tools before this call, and what the model did next. */
  answers: string[];
  calls: { name: string; args: any }[];
  text: string;
}

/** Answers for everything outside of Snaptrip, except the model. */
export class World {
  mapDown = false;
  faresDown = false;
  readonly models: ModelCall[] = [];
  private readonly spots = new Map<string, Spot>();

  private readonly spec: WorldSpec;

  constructor(spec: WorldSpec) {
    this.spec = spec;
    for (const place of spec.places) {
      this.spots.set(placeId(place.name), { ...place, hours: place.hours ?? usual(place.name) });
    }
  }

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    if (url.includes('places.googleapis.com')) {
      if (this.mapDown) return json({}, 503);
      if (url.includes(':searchText')) return json({ places: this.search(body) });
      const id = decodeURIComponent(url.split('/').at(-1)!);
      const spot = this.spots.get(id);
      return spot ? json(this.shown(id, spot)) : json({}, 404);
    }
    if (url.includes('routes.googleapis.com')) {
      return this.mapDown ? json({}, 503) : json(this.route(body));
    }
    if (url.includes('kiwi')) return json(this.kiwi(body));
    if (url.includes('aiplatform.googleapis.com')) return this.model(url, init, body);
    throw new TypeError(`Nothing answers at ${new URL(url).host}`);
  }

  // --- the map -------------------------------------------------------------------------------------

  private shown(id: string, { name, at, hours }: Spot, types: string[] = []) {
    return {
      id,
      displayName: { text: name },
      formattedAddress: name,
      location: { latitude: at[0], longitude: at[1] },
      types,
      ...(hours && { regularOpeningHours: { periods: periods(hours) } }),
    };
  }

  private search(body: any): unknown[] {
    const text = String(body.textQuery);
    const own = fold(text.split(',')[0]!);
    const area = AREAS[own.replace(/ city$/, '')];
    if (area) {
      const name = text.split(',')[0]!.replace(/ city$/i, '');
      const id = `city-${fold(name).replaceAll(' ', '-')}`;
      const spot = { name, at: area, hours: 'always' as const };
      this.spots.set(id, spot);
      return [this.shown(id, spot, CITY_TYPES)];
    }
    const words = own.split(' ').filter((w) => w.length > 2);
    const score = (name: string) => {
      const named = fold(name)
        .split(' ')
        .filter((w) => w.length > 2);
      const hits = named.filter((w) => words.includes(w)).length;
      return hits / Math.max(1, Math.min(named.length, words.length));
    };
    const known = [...this.spots]
      .map(([id, spot]) => ({ id, spot, s: score(spot.name) }))
      .filter(({ id, s }) => s >= 0.66 && !id.startsWith('city-'))
      .sort((a, b) => b.s - a.s)
      .slice(0, 3);
    if (known.length) return known.map(({ id, spot }) => this.shown(id, spot));
    if (!words.length) return [];
    // A place that nobody wrote down exists too. Models know more places than this file.
    const said = Object.keys(AREAS)
      .filter((name) => holds(fold(text), name))
      .sort((a, b) => b.length - a.length)[0];
    const bias = body.locationBias?.circle?.center;
    const near: At | null = said
      ? AREAS[said]!
      : bias
        ? [bias.latitude, bias.longitude]
        : body.locationBias?.rectangle
          ? [
              body.locationBias.rectangle.low.latitude + 0.4,
              body.locationBias.rectangle.low.longitude + 0.4,
            ]
          : null;
    if (!near) return [];
    const n = hash(own);
    const name = text.split(',')[0]!.trim();
    const spot: Spot = {
      name,
      at: [near[0] + ((n % 41) - 20) / 1500, near[1] + ((Math.floor(n / 41) % 41) - 20) / 1500],
      // One of five has no hours, always the same ones.
      hours: Math.floor(n / 1681) % 5 === 0 ? null : usual(name),
    };
    const id = `x-${own.replaceAll(' ', '-')}-${said ?? 'here'}`.replaceAll(' ', '-');
    this.spots.set(id, spot);
    return [this.shown(id, spot)];
  }

  private route(body: any): unknown {
    const at = ({ location, placeId: id }: any): At | undefined =>
      location ? [location.latLng.latitude, location.latLng.longitude] : this.spots.get(id)?.at;
    const points = [body.origin, ...(body.intermediates ?? []), body.destination].map(at);
    if (points.some((p) => !p)) return {};
    const mode = body.travelMode as string;
    const minutes = (distance: number) => {
      if (mode === 'WALK') return (distance / 4.5) * 60;
      if (mode === 'TRANSIT') return 9 + (distance / (distance > 40 ? 90 : 24)) * 60;
      const fast = Math.max(0, distance - 60);
      const middle = Math.min(45, Math.max(0, distance - 15));
      return 4 + (Math.min(15, distance) / 24) * 60 + (middle / 40) * 60 + (fast / 65) * 60;
    };
    return {
      routes: [
        {
          legs: points.slice(1).map((to, i) => {
            const distance = Math.max(0.2, km(points[i]!, to!) * 1.3);
            const duration = `${Math.round(minutes(distance) * 60)}s`;
            return {
              duration,
              distanceMeters: Math.round(distance * 1000),
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
              steps:
                mode === 'TRANSIT'
                  ? [
                      {
                        travelMode: 'TRANSIT',
                        staticDuration: duration,
                        transitDetails: {
                          stopDetails: { departureTime: body.departureTime },
                          stopCount: 5,
                          transitLine: {
                            nameShort: 'Line 1',
                            vehicle: { name: { text: 'Train' } },
                          },
                        },
                      },
                    ]
                  : [],
            };
          }),
        },
      ],
    };
  }

  // --- fares ---------------------------------------------------------------------------------------

  private kiwi(body: any): unknown {
    const said = (content: unknown) => ({
      jsonrpc: '2.0',
      id: 1,
      result: { isError: false, content: [{ type: 'text', text: JSON.stringify(content) }] },
    });
    if (this.faresDown) return said({ error: 'Search is unavailable', itineraries: [] });
    const asked = body.params.arguments;
    const iso = (day: string) => day.split('/').reverse().join('-');
    const people = asked.adults + (asked.children ?? 0);
    const usualFares: Fares[] = [
      { each: 2_600_000, out: ['07:10', '10:20'], back: ['17:30', '20:40'], carrier: 'XB' },
      { each: 2_950_000, out: ['09:40', '12:50'], back: ['19:10', '22:20'], carrier: 'XC' },
      { each: 2_200_000, out: ['17:50', '21:00'], back: ['06:40', '09:50'], carrier: 'XD' },
    ];
    const fares = this.spec.fares?.[`${asked.flyFrom}-${asked.flyTo}`] ?? usualFares;
    const way = (
      from: string,
      to: string,
      day: string,
      [departs, arrives]: [string, string],
      code: string,
    ) => ({
      segments: [
        {
          from,
          to,
          carrier: code,
          carrierName:
            { XB: 'Example Air', XC: 'Sample Airways', XD: 'Specimen Jet' }[code] ?? code,
          flightNumber: `${100 + (hash(from + to + departs) % 800)}`,
          departureTime: `${iso(day)}T${departs}:00`,
          arrivalTime: `${iso(day)}T${arrives}:00`,
        },
      ],
    });
    return said({
      error: null,
      currency: 'IDR',
      resultsCount: fares.length,
      itineraries: fares.map((fare, i) => ({
        id: `fare-${i}`,
        price: fare.each * people,
        bookingUrl: 'https://www.kiwi.com/deep',
        baggage: { checkedBag: 0 },
        outbound: way(asked.flyFrom, asked.flyTo, asked.departureDate, fare.out, fare.carrier),
        inbound: way(asked.flyTo, asked.flyFrom, asked.returnDate, fare.back, fare.carrier),
      })),
    });
  }

  // --- the model -----------------------------------------------------------------------------------

  /** Koper's own calls go to Vertex AI as they are. A web search reads the pages of this world. */
  private async model(url: string, init: RequestInit, body: any): Promise<Response> {
    const research = Boolean(body.tools?.some((t: any) => 'googleSearch' in t));
    const started = Date.now();
    const call: ModelCall = {
      at: started,
      ms: 0,
      mayCall: body.toolConfig?.functionCallingConfig?.mode !== 'NONE',
      research,
      status: 0,
      input: 0,
      cached: 0,
      output: 0,
      finish: null,
      answers: (body.contents?.at(-1)?.parts ?? [])
        .filter((p: any) => p.functionResponse)
        .map((p: any) => String(p.functionResponse.response.result)),
      calls: [],
      text: '',
    };
    this.models.push(call);
    if (research) return this.read(url, init, body, call, started);
    const response = await fetch(url, init);
    call.status = response.status;
    if (!response.ok || !response.body) {
      const said = await response.text();
      console.error(`  vertex ${response.status}: ${said.slice(0, 300)}`);
      return new Response(said, { status: response.status, headers: response.headers });
    }
    const [mine, theirs] = response.body.tee();
    void this.count(mine, call, started).catch(() => undefined);
    return new Response(theirs, { status: response.status, headers: response.headers });
  }

  private async count(stream: ReadableStream<Uint8Array>, call: ModelCall, started: number) {
    let text = '';
    const decoder = new TextDecoder();
    for await (const chunk of stream as any) text += decoder.decode(chunk, { stream: true });
    for (const line of text.split('\n').filter((l) => l.startsWith('data:'))) {
      const chunk = JSON.parse(line.slice(5));
      const usage = chunk.usageMetadata;
      if (usage) {
        call.input = usage.promptTokenCount ?? call.input;
        call.cached = usage.cachedContentTokenCount ?? call.cached;
        call.output = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
      }
      call.finish = chunk.candidates?.[0]?.finishReason ?? call.finish;
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        if (part.functionCall)
          call.calls.push({ name: part.functionCall.name, args: part.functionCall.args });
        else if (part.text && !part.thought) call.text += part.text;
      }
    }
    call.ms = Date.now() - started;
  }

  private async read(url: string, init: RequestInit, body: any, call: ModelCall, started: number) {
    const { pages } = this.spec;
    const results = pages.map((p, i) => `[${i + 1}] ${p.title} (${p.url})\n${p.text}`).join('\n\n');
    const answer = await fetch(url, {
      ...init,
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            ...(body.systemInstruction?.parts ?? []),
            {
              text: `These are the only search results there are:\n\n${results}\n\nEnd with one more line "PAGES: " and the numbers of the results you used, or "PAGES: none" when no result answers the question.`,
            },
          ],
        },
        contents: body.contents,
        generationConfig: {
          maxOutputTokens: 4000,
          temperature: 0,
          thinkingConfig: { thinkingLevel: 'LOW' },
        },
      }),
    });
    call.status = answer.status;
    if (!answer.ok) return answer;
    await this.count(answer.clone().body!, call, started);
    const text = (await answer.text())
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .flatMap((l) => JSON.parse(l.slice(5)).candidates?.[0]?.content?.parts ?? [])
      .filter((p: any) => p.text && !p.thought)
      .map((p: any) => p.text)
      .join('');
    const used = (/PAGES:\s*(.*)\s*$/.exec(text)?.[1]?.match(/\d+/g) ?? []).map(Number);
    const said = text.replace(/\s*PAGES:.*\s*$/, '');
    const chunk = {
      candidates: [
        {
          content: { role: 'model', parts: [{ text: said }] },
          finishReason: 'STOP',
          groundingMetadata: {
            groundingChunks: used.flatMap((n) =>
              pages[n - 1] ? [{ web: { title: pages[n - 1]!.title, uri: pages[n - 1]!.url } }] : [],
            ),
            webSearchQueries: ['query'],
          },
        },
      ],
      usageMetadata: { promptTokenCount: call.input, candidatesTokenCount: call.output },
    };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  }
}
