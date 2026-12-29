import type { SnaptripDataProvider, TripDocument } from '@snaptrip/shared';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Photos } from '../../src/media/photos.js';
import { Proofs } from '../../src/proofs/proofs.js';
import type { TestBrowser } from '../support/browser.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { fakeGoogleMaps } from '../support/google-maps.js';
import { startServer, type TestServer } from '../support/server.js';
import { apply, newId, plannedTrip, stop } from '../support/trips.js';

const DAY = 24 * 60 * 60_000;
const PDF = new Uint8Array(
  readFileSync(new URL('../../../../content/samples/sample-flight-return.pdf', import.meta.url)),
);

let database: TestDatabase;
let server: TestServer;
let ana: TestBrowser;
let provider: SnaptripDataProvider;
let trip: TripDocument;

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.drop());
beforeEach(async () => {
  await database.empty();
  server = await startServer(database, { env: { GOOGLE_MAPS_SERVER_API_KEY: 'a-test-key' } });
  ana = server.browser();
  await ana.signIn('ana');
  provider = ana.provider;
  trip = await plannedTrip(provider);
  return () => server.close();
});

const flight = {
  category: 'flight',
  provider: 'Example Air',
  confirmation_code: 'K7X9Q2',
  total: 3_450_000,
  currency: 'IDR',
  payment_status: 'paid',
  passengers: 2,
  segments: [
    {
      from: 'CGK',
      to: 'DPS',
      depart_date: '2027-02-12',
      depart_time: '09:10',
      arrive_date: '2027-02-12',
      arrive_time: '12:05',
      carrier: 'Example Air',
      number: 'XA 101',
      page: 1,
    },
    {
      from: 'DPS',
      to: 'CGK',
      depart_date: '2027-02-15',
      depart_time: '18:30',
      arrive_date: '2027-02-15',
      arrive_time: '19:20',
      carrier: 'Example Air',
      number: 'XA 102',
      page: 2,
    },
  ],
  stay: null,
  confidence: 0.95,
  unsure: [],
};
const reads = (...bookings: unknown[]) => {
  server.reader.reply = () => ({ text: JSON.stringify({ bookings }) });
};
const upload = (bytes: Uint8Array<ArrayBuffer> = PDF, fileName = 'ticket.pdf') =>
  provider.proofs.upload({ tripId: trip.id, fileName, bytes });
const text = (value: string) => new TextEncoder().encode(value);
const stored = (shelf: string) => {
  const folder = join(server.uploads, 'private', shelf, trip.id);
  return existsSync(folder) ? readdirSync(folder) : [];
};

describe('booking files', () => {
  it('turn into one booking with one total, only when the traveler says so', async () => {
    reads(flight);
    const proof = await upload();
    expect(proof).toMatchObject({
      status: 'pending_confirmation',
      extraction: {
        bookings: [
          { confirmationMasked: 'K7••••', total: 3_450_000, segments: [{ number: 'XA101' }, {}] },
        ],
      },
    });
    const [asked] = server.reader.asked;
    expect(asked!.schema).toBeDefined();
    expect((await provider.trips.get({ tripId: trip.id })).version).toBe(trip.version);

    const confirm = {
      proofId: proof.id,
      bookingIndex: 0,
      paymentStatus: 'paid' as const,
      itemIds: null,
      amountIdr: null,
      clientMutationId: newId('m'),
      baseVersion: trip.version,
    };
    const result = await provider.proofs.confirm(confirm);
    if (result.status !== 'applied') throw new Error(result.status);
    expect(Object.values(result.trip.bookings)).toMatchObject([
      { amountIdr: 3_450_000, priceSource: 'proof_extracted', paymentStatus: 'paid' },
    ]);
    const items = Object.values(result.trip.items);
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.locked && i.type === 'flight')).toBe(true);
    // Sent twice, it is one booking. A second review of the same file is refused.
    expect((await provider.proofs.confirm(confirm)).status).toBe('duplicate');
    await expect(
      provider.proofs.confirm({ ...confirm, clientMutationId: newId('m') }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // The code itself is nowhere, not even in what the model answered.
    for (const table of ['trips', 'trip_ops', 'booking_documents', 'bookings']) {
      const { rows } = await database.client.query(`SELECT t::text FROM "${table}" t`);
      expect(JSON.stringify(rows)).not.toContain('K7X9Q2');
    }
    expect(server.logs.join()).not.toContain('K7X9Q2');
  });

  it('are read once more when the first answer does not fit, and allow what is left out', async () => {
    const { arrive_time: _, ...ride } = flight.segments[0]!;
    const bus = {
      ...flight,
      category: 'transport',
      passengers: undefined,
      segments: [{ ...ride, from: 'Jakarta', to: 'Bandung', carrier: null, number: null }],
    };
    const answers = ['{"bookings": [{"category": "bus"}]}', JSON.stringify({ bookings: [bus] })];
    server.reader.asked = [];
    server.reader.reply = () => ({ text: answers.shift()! });
    expect(await upload()).toMatchObject({
      status: 'pending_confirmation',
      extraction: { bookings: [{ ride: { from: 'Jakarta', arriveTime: null } }] },
    });
    expect(server.reader.asked).toHaveLength(2);
    expect(server.logs.join()).toContain('bookings.0.category');
  });

  it('keep numbers of people and cards out, and never guess a price', async () => {
    reads(
      {
        ...flight,
        provider: 'Example Air 3174051203990001',
        total: 200,
        currency: null,
        payment_status: 'unknown',
      },
      // Without a date it is no flight yet.
      { ...flight, segments: [{ ...flight.segments[0], depart_date: 'soon' }] },
    );
    const proof = await upload();
    expect(proof.extraction!.bookings).toHaveLength(1);
    expect(proof.extraction!.bookings[0]).toMatchObject({
      provider: 'Example Air',
      total: null,
      currency: null,
      paymentStatus: 'unknown',
      lowConfidenceFields: ['total', 'the other bookings (2 in all)'],
    });
  });

  it('can be a train ticket, which finds its place in the plan', async () => {
    const { segments: _, ...rest } = flight;
    const leg = {
      from: 'Surabaya Gubeng',
      to: 'Malang',
      depart_date: '2027-02-12',
      depart_time: '07.10',
      arrive_date: '2027-02-12',
      arrive_time: '09:25',
      carrier: 'Contoh Rail',
      number: '301',
      page: 1,
    };
    const train = { ...rest, category: 'transport', provider: 'Contoh Rail', total: 96_000 };
    reads(
      { ...train, segments: [leg] },
      { ...train, segments: [{ ...leg, arrive_date: '', arrive_time: '' }] },
      { ...train, segments: [leg, { ...leg, depart_date: '2027-02-14' }] },
      { ...train, segments: [{ ...leg, depart_date: 'soon' }] },
    );
    const proof = await upload();
    const { bookings } = proof.extraction!;
    expect(
      bookings.map((b) => b.ride && [b.ride.from, b.ride.departTime, b.ride.arriveTime]),
    ).toEqual([
      ['Surabaya Gubeng', '07:10', '09:25'],
      ['Surabaya Gubeng', '07:10', null],
      ['Surabaya Gubeng', '07:10', '09:25'],
      undefined,
    ]);
    expect(bookings.map((b) => b.lowConfidenceFields)).toEqual([
      [],
      [],
      ['the way back'],
      ['segments'],
    ]);
    const result = await provider.proofs.confirm({
      proofId: proof.id,
      bookingIndex: 0,
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      clientMutationId: newId('m'),
      baseVersion: trip.version,
    });
    if (result.status !== 'applied') throw new Error(result.status);
    expect(Object.values(result.trip.items).find((i) => i.type === 'transfer')).toMatchObject({
      label: 'Contoh Rail Surabaya Gubeng → Malang',
      startTime: '07:10',
      endTime: '09:25',
      dayId: result.trip.days[0]!.id,
      locked: true,
    });
  });

  it('put a hotel on the map when it is known there, and go on without it otherwise', async () => {
    const hotel = {
      ...flight,
      category: 'stay',
      provider: 'Sanur Beach Hotel',
      confirmation_code: null,
      segments: [],
      stay: { check_in: '2027-02-12', check_out: '2027-02-15', check_in_time: '14:00', page: 1 },
    };
    const other = { ...hotel, provider: 'Quiet Garden Inn' };
    reads(hotel, other);
    fakeGoogleMaps(server.web, { 'Sanur Beach Hotel': { lat: -8.69, lng: 115.26 } });
    const proof = await upload();
    const placeOf = async (bookingIndex: number, label: string) => {
      const { version } = await provider.trips.get({ tripId: trip.id });
      const result = await provider.proofs.confirm({
        proofId: proof.id,
        bookingIndex,
        paymentStatus: 'paid',
        itemIds: null,
        amountIdr: null,
        clientMutationId: newId('m'),
        baseVersion: version,
      });
      if (result.status !== 'applied') throw new Error(result.status);
      return Object.values(result.trip.items).find((i) => i.label === label)?.placeId;
    };
    expect(await placeOf(0, 'Sanur Beach Hotel')).toBe('Sanur Beach Hotel');
    expect(await placeOf(1, 'Quiet Garden Inn')).toBeNull();
  });

  it('lose every long number and code, however it is written', async () => {
    const written = [
      'Example Air C1234567',
      'Example Air 4111–1111–1111–1111',
      'Example Air 4111/1111/1111/1111',
      'Example Air (ref K7X9Q2)',
      'Example Air K7X 9Q2',
      'ana@example.test Example Air',
    ];
    reads(
      ...written.map((provider) => ({
        ...flight,
        provider,
        segments: [{ ...flight.segments[0], carrier: provider, number: 'C1234567' }],
      })),
      ...Array.from({ length: 6 }, () => flight),
    );
    const { bookings } = (await upload()).extraction!;
    expect(bookings).toHaveLength(10);
    for (const booking of bookings.slice(0, 6)) {
      expect(booking.provider).toMatch(/^Example Air( \(ref \))?$/);
      expect(booking.segments[0]).toMatchObject({ carrier: booking.provider, number: '' });
    }
    // Two did not fit. The traveler is asked to look at the file for them.
    expect(bookings[0]!.lowConfidenceFields).toEqual(['the other bookings (12 in all)']);
  });

  it('stay for the day in which a late or partial confirmation can be undone', async () => {
    reads(flight, { ...flight, confirmation_code: 'Z9Z9Z9' });
    const proof = await upload();
    server.runtime.skip(DAY - 60_000);
    const confirmed = await provider.proofs.confirm({
      proofId: proof.id,
      bookingIndex: 0,
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      clientMutationId: 'first',
      baseVersion: trip.version,
    });
    expect(confirmed.status).toBe('applied');
    const sweep = () => server.get(Proofs).sweep();
    server.runtime.skip(120_000);
    await sweep();
    expect(stored('proofs')).toEqual([proof.id]);
    await provider.trips.undoMutation({
      tripId: trip.id,
      mutationId: 'first',
      clientMutationId: newId('u'),
    });
    await sweep();
    expect(stored('proofs')).toEqual([proof.id]);
    server.runtime.skip(DAY + 1000);
    await sweep();
    expect(stored('proofs')).toEqual([]);
  });

  it('stay with the trip when only a part of them was used', async () => {
    reads(flight, { ...flight, confirmation_code: 'Z9Z9Z9' });
    const [used, unused] = [await upload(), await upload()];
    await provider.proofs.confirm({
      proofId: used.id,
      bookingIndex: 0,
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      clientMutationId: newId('m'),
      baseVersion: trip.version,
    });
    // Twice, as when the first answer was lost.
    for (const _ of [1, 2]) {
      expect(await provider.proofs.discard({ proofId: used.id })).toMatchObject({
        status: 'confirmed',
      });
      expect(await provider.proofs.discard({ proofId: unused.id })).toMatchObject({
        status: 'discarded',
      });
    }
    expect((await upload()).duplicateOf).toBe('ticket.pdf');
  });

  it('are refused with the reason, whatever their name says', async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
    expect(await upload(text('MZ this is a program'), 'ticket.pdf')).toMatchObject({
      status: 'failed',
      failure: 'UNSUPPORTED',
    });
    expect(await upload(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatchObject({
      failure: 'UNSUPPORTED',
    });
    expect(await upload(text('%PDF-1.7 not really'))).toMatchObject({ failure: 'UNREADABLE' });
    expect(await upload(new Uint8Array(png.subarray(0, 40)))).toMatchObject({
      failure: 'UNREADABLE',
    });
    expect(await upload(pdf({ pages: 21 }))).toMatchObject({ failure: 'TOO_MANY_PAGES' });
    expect(await upload(pdf({ locked: true }))).toMatchObject({ failure: 'ENCRYPTED' });
    // No model was asked about any of them, and a program was not even stored.
    expect(server.reader.asked).toHaveLength(0);
    expect(stored('proofs')).toHaveLength(4);
  });

  it('go out as a smaller picture without where it was taken', async () => {
    reads(flight);
    await upload(new Uint8Array(await photo()), 'screenshot.jpg');
    const [part] = server.reader.asked[0]!.parts;
    if (!('file' in part!)) throw new Error('No file was sent');
    expect(part.mimeType).toBe('image/jpeg');
    expect((await sharp(part.file).metadata()).exif).toBeUndefined();
  });

  it('are not kept when they could not be read for a reason of ours', async () => {
    server.reader.reply = () => {
      throw new Error('quota for project-1234');
    };
    await expect(upload()).rejects.toMatchObject({
      code: 'UPSTREAM_DEGRADED',
      message: expect.stringContaining('cannot be read right now'),
    });
    expect(await provider.proofs.list({ tripId: trip.id })).toEqual([]);
    expect(stored('proofs')).toEqual([]);
    expect(server.logs.join()).not.toContain('project-1234');
  });

  it('belong to one person', async () => {
    reads(flight);
    const proof = await upload();
    const bob = server.browser();
    await bob.signIn('bob');
    const { proofs } = bob.provider;
    const hidden = { code: 'NOT_FOUND' };
    await expect(proofs.file({ proofId: proof.id })).rejects.toMatchObject(hidden);
    await expect(proofs.remove({ proofId: proof.id })).rejects.toMatchObject(hidden);
    await expect(proofs.discard({ proofId: proof.id })).rejects.toMatchObject(hidden);
    await expect(proofs.list({ tripId: trip.id })).rejects.toMatchObject(hidden);
    const mine = await provider.proofs.file({ proofId: proof.id });
    expect(mine.mimeType).toBe('application/pdf');
    expect(Buffer.from(mine.bytes).equals(Buffer.from(PDF))).toBe(true);
    expect((await upload()).duplicateOf).toBe('ticket.pdf');
  });

  it('are deleted a day after nothing needs them, and at once when asked', async () => {
    reads(flight);
    const [linked, waiting] = [await upload(), await upload()];
    const result = await provider.proofs.confirm({
      proofId: linked.id,
      bookingIndex: 0,
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      clientMutationId: 'confirm-1',
      baseVersion: trip.version,
    });
    if (result.status !== 'applied') throw new Error(result.status);
    const proofs = server.get(Proofs);
    const ids = async () => (await provider.proofs.list({ tripId: trip.id })).map((p) => p.id);

    server.runtime.skip(DAY + 1000);
    await proofs.sweep();
    expect(await ids()).toEqual([linked.id]);
    expect(stored('proofs')).toEqual([linked.id]);
    expect(waiting.id).not.toBe(linked.id);

    // Undone: the file waits a day, in case that is taken back too.
    await provider.trips.undoMutation({
      tripId: trip.id,
      mutationId: 'confirm-1',
      clientMutationId: newId('u'),
    });
    await proofs.sweep();
    expect(await ids()).toEqual([linked.id]);
    server.runtime.skip(DAY + 1000);
    await proofs.sweep();
    expect(await ids()).toEqual([]);

    const again = await upload();
    await provider.proofs.remove({ proofId: again.id });
    expect(stored('proofs')).toEqual([]);
    await upload();
    await provider.trips.delete({ tripId: trip.id });
    await expect.poll(() => stored('proofs')).toEqual([]);
  });
});

describe('photos for a story', () => {
  const add = async (fileName = 'a.jpg') =>
    provider.photos.upload({ tripId: trip.id, fileName, bytes: new Uint8Array(await photo()) });

  it('are drawn anew without place and camera, and shown to their owner only', async () => {
    const draft = await add();
    expect(draft).toMatchObject({ hadMetadata: true, isCover: true, itemId: null });
    const own = await ana.get(draft.previewUrl);
    expect(own.headers.get('content-type')).toBe('image/webp');
    expect(own.headers.get('cache-control')).toContain('private');
    const { exif, format, width } = await sharp(Buffer.from(await own.arrayBuffer())).metadata();
    expect({ exif, format, width }).toEqual({ exif: undefined, format: 'webp', width: 2000 });

    const bob = server.browser();
    expect((await bob.get(draft.previewUrl)).status).toBe(401);
    await bob.signIn('bob');
    expect((await bob.get(draft.previewUrl)).status).toBe(404);
    await expect(
      provider.photos.upload({ tripId: trip.id, fileName: 'x.png', bytes: text('no picture') }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('have one cover, also after removing and bringing back', async () => {
    trip = await apply(provider, trip, [stop(trip, 'a')]);
    const [one, two] = [await add('1.jpg'), await add('2.jpg')];
    await provider.photos.update({ photoId: two.id, isCover: true, itemId: 'a', caption: 'Hi' });
    await expect(
      provider.photos.update({ photoId: two.id, itemId: 'nowhere' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const covers = async () =>
      (await provider.photos.list({ tripId: trip.id })).map((p) => [p.fileName, p.isCover]);
    expect(await covers()).toEqual([
      ['1.jpg', false],
      ['2.jpg', true],
    ]);
    await provider.photos.remove({ photoId: two.id });
    expect(await covers()).toEqual([['1.jpg', true]]);
    expect(await provider.photos.restore({ photoId: two.id })).toMatchObject([
      { id: one.id, isCover: false },
      { id: two.id, isCover: true, caption: 'Hi', itemId: 'a' },
    ]);
    await provider.photos.remove({ photoId: two.id });
    server.runtime.skip(DAY + 1000);
    await server.get(Photos).sweep();
    await expect(provider.photos.restore({ photoId: two.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(stored('story-drafts')).toEqual([one.id]);
  });
});

/** A wide picture that says where it was taken. */
function photo(): Promise<Buffer> {
  return sharp({ create: { width: 2400, height: 300, channels: 3, background: '#678' } })
    .withExif({ IFD0: { Make: 'Camera' }, IFD3: { GPSLatitude: '8/1 30/1 0/1' } })
    .jpeg()
    .toBuffer();
}

/** A PDF written by hand: empty pages, or one that asks for a password. */
function pdf({
  pages = 1,
  locked = false,
}: {
  pages?: number;
  locked?: boolean;
}): Uint8Array<ArrayBuffer> {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`,
    ...kids.map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>'),
    ...(locked
      ? [
          `<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${'ab'.repeat(32)}> /U <${'cd'.repeat(32)}> >>`,
        ]
      : []),
  ];
  let out = '%PDF-1.4\n';
  const at = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const start = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += at.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const encrypt = locked ? ` /Encrypt ${objects.length} 0 R /ID [<00> <00>]` : '';
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encrypt} >>\nstartxref\n${start}\n%%EOF`;
  return text(out);
}
