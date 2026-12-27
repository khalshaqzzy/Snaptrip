import {
  addDays,
  maskConfirmationCode,
  type ExtractedBooking,
  type Proof,
  type TripDocument,
} from '@snaptrip/shared';
import { airportForCity } from './travel.js';

const MAX_BYTES = 10 * 1024 * 1024;

export function detectProofMimeType(bytes: Uint8Array): string | null {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('\x89PNG\r\n')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  return null;
}

/** Deterministic fast content hash for duplicate detection in the mock. */
export function contentHash(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${bytes.length}`;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Scripted extraction chosen by file name:
 * `encrypted`, `unreadable`, `unknown-payment`, `foreign`, `hotel`, `two-bookings`,
 * `low-confidence`, or by default a paid round trip matching the trip dates and airports.
 */
export function extractProof(
  fileName: string,
  bytes: Uint8Array,
  doc: TripDocument,
): Pick<Proof, 'failure' | 'extraction'> {
  if (bytes.length > MAX_BYTES) return { failure: 'TOO_LARGE', extraction: null };
  if (!detectProofMimeType(bytes)) return { failure: 'UNSUPPORTED', extraction: null };
  const lower = fileName.toLowerCase();
  if (lower.includes('encrypted')) return { failure: 'ENCRYPTED', extraction: null };
  if (lower.includes('unreadable')) return { failure: 'UNREADABLE', extraction: null };

  const startDate = doc.brief.dates.value?.startDate ?? '2027-02-12';
  const endDate = doc.brief.dates.value?.endDate ?? addDays(startDate, 3);
  const fromIata = airportForCity(doc.brief.origin.value) ?? 'CGK';
  const toIata = airportForCity(doc.brief.destinations.value[0]) ?? 'DPS';
  const travelers =
    doc.brief.travelers.value.adults +
    doc.brief.travelers.value.children +
    doc.brief.travelers.value.infants;
  const destination = doc.brief.destinations.value[0] ?? 'Bali';

  const stayBooking: ExtractedBooking = {
    category: 'stay',
    provider: `${destination} Courtyard Guesthouse`,
    confirmationMasked: maskConfirmationCode('STAY92'),
    total: 2_100_000,
    currency: 'IDR',
    paymentStatus: 'booked_pay_later',
    passengers: travelers,
    segments: [],
    stay: {
      checkIn: startDate,
      checkOut: endDate,
      sourcePage: lower.includes('two-bookings') ? 2 : 1,
    },
    confidence: 0.94,
    lowConfidenceFields: [],
  };

  if (lower.includes('hotel') && !lower.includes('two-bookings')) {
    return { failure: null, extraction: { bookings: [stayBooking] } };
  }

  const foreign = lower.includes('foreign');
  const lowConfidence = lower.includes('low-confidence');
  // Arrives at 12:05 (later than the drafted 10:45 outbound), so confirming on a cold-start Bali
  // trip surfaces a Day 1 flight-buffer conflict with lunch.
  const flightBooking: ExtractedBooking = {
    category: 'flight',
    provider: 'Example Air',
    confirmationMasked: maskConfirmationCode('SAMPLE'),
    total: foreign ? 320 : 3_450_000,
    currency: foreign ? 'SGD' : 'IDR',
    paymentStatus: lower.includes('unknown-payment') ? 'unknown' : 'paid',
    passengers: travelers || 2,
    segments: [
      {
        from: fromIata,
        to: toIata,
        departDate: startDate,
        departTime: '09:10',
        arriveDate: startDate,
        arriveTime: '12:05',
        carrier: 'Example Air',
        number: 'XA101',
        sourcePage: 1,
      },
      {
        from: toIata,
        to: fromIata,
        departDate: endDate,
        departTime: '18:30',
        arriveDate: endDate,
        arriveTime: '19:20',
        carrier: 'Example Air',
        number: 'XA102',
        sourcePage: 2,
      },
    ],
    stay: null,
    confidence: lowConfidence ? 0.58 : 0.96,
    lowConfidenceFields: lowConfidence ? ['total', 'passengers'] : [],
  };

  if (lower.includes('two-bookings')) {
    return { failure: null, extraction: { bookings: [flightBooking, stayBooking] } };
  }

  return { failure: null, extraction: { bookings: [flightBooking] } };
}
