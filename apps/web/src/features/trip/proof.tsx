import {
  airportZone,
  bookingOf,
  computeLedger,
  coveredBooking,
  flightsElsewhere,
  formatIdr,
  isBooked,
  matchProofItems,
  proofConfirmOps,
  proofItems,
  SnaptripError,
  type ExtractedBookingsPayload,
  type Item,
  type PaymentStatus,
  type Proof,
  type TripDocument,
} from '@snaptrip/shared';
import {
  CheckCircleIcon,
  FileIcon,
  FilePdfIcon,
  PaperclipIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  data,
  errorSentence,
  errorText,
  newId,
  persist,
  persistRemoval,
  queryClient,
} from '../../lib/data/client.js';
import { dateSpan, dayMonth, plural, weekday } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { LoadFailed, Notice, Skeleton } from '../../ui/feedback.js';
import { Checkbox, ChoiceCard, Field, Select } from '../../ui/fields.js';
import { Koper } from '../../ui/koper.js';
import { Dialog } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { Tag } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';
import { BookedForm } from './book.js';
import { closeDialog, openDialog, useDesk, useTrip } from './context.js';
import { acceptTrip, rememberEdit, savedVersion, undoLast } from './edits.js';
import {
  checkFile,
  isBeingRead,
  keepProof,
  MAX_FILES,
  PROOF_FAILURE,
  proofFileQuery,
  reloadProofs,
  useProofs,
} from './files.js';
import { Impact } from './impact.js';
import { AmountField, useAmount } from './price.js';
import { ProofPages } from './proofpages.js';

type Extracted = ExtractedBookingsPayload['bookings'][number];

export function ProofDialog() {
  const dialog = useDesk((s) => s.dialog);
  const { id } = useTrip();
  const proofs = useProofs(id);
  const open = dialog?.kind === 'proof';
  const proof = open ? proofs.data?.find((p) => p.id === dialog.proofId) : undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      size={open && dialog.proofId ? 'xl' : 'lg'}
      title={proof ? titleOf(proof) : 'Booking files'}
      description={
        proof
          ? proof.fileName
          : 'Add a confirmation and Koper compares it with your plan. Nothing changes until you confirm.'
      }
    >
      {!open ? null : !dialog.proofId ? (
        <Files itemId={dialog.itemId ?? null} />
      ) : proof ? (
        <Review key={proof.id} proof={proof} itemId={dialog.itemId ?? null} />
      ) : proofs.isPending ? (
        <Skeleton className="h-72 rounded-lg" />
      ) : proofs.isError ? (
        <LoadFailed what="Your booking files" onRetry={() => void proofs.refetch()} />
      ) : (
        <p className="text-slate">This file was deleted.</p>
      )}
    </Dialog>
  );
}

const titleOf = (proof: Proof) =>
  proof.status === 'confirmed'
    ? 'Booking file'
    : proof.status === 'failed'
      ? 'This file could not be read'
      : isBeingRead(proof)
        ? 'Reading your file'
        : 'Check before it goes in your plan';

// --- adding files ----------------------------------------------------------------------------------

interface Upload {
  key: string;
  name: string;
  /** Null while the file is being checked and read. */
  problem: string | null;
}

function Files({ itemId }: { itemId: string | null }) {
  const { id } = useTrip();
  const proofs = useProofs(id);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = uploads.some((u) => !u.problem);

  const add = async (files: File[]) => {
    if (!files.length || busy) return;
    if (files.length > MAX_FILES) {
      toast({
        tone: 'info',
        message: `Only the first ${MAX_FILES} files are added. Add the rest after them`,
      });
    }
    const batch = files.slice(0, MAX_FILES).map((file) => ({ file, key: newId('file') }));
    setUploads(batch.map(({ key, file }) => ({ key, name: file.name, problem: null })));
    const added: Proof[] = [];
    for (const { key, file } of batch) {
      const fail = (problem: string) =>
        setUploads((all) => all.map((u) => (u.key === key ? { ...u, problem } : u)));
      try {
        const checked = await checkFile(file);
        if ('problem' in checked) {
          fail(PROOF_FAILURE[checked.problem]);
          continue;
        }
        const proof = await data().proofs.upload({
          tripId: id,
          fileName: file.name,
          bytes: checked.bytes,
        });
        keepProof(proof);
        added.push(proof);
        setUploads((all) => all.filter((u) => u.key !== key));
      } catch (error) {
        fail(errorText(error));
      }
    }
    // One file is almost always the one to look at now. The dialog may be closed by then.
    const here = useDesk.getState().dialog;
    if (batch.length === 1 && added[0] && here?.kind === 'proof' && !here.proofId) {
      openDialog({ kind: 'proof', proofId: added[0].id, ...(itemId && { itemId }) });
    }
  };
  const paste = useRef(add);
  useEffect(() => {
    paste.current = add;
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void paste.current(files);
    };
    addEventListener('paste', onPaste);
    return () => removeEventListener('paste', onPaste);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="application/pdf,image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        aria-disabled={busy}
        onClick={() => !busy && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add([...e.dataTransfer.files]);
        }}
        className={cx(
          'flex items-center gap-3 rounded-lg border border-dashed p-3 text-left transition-colors',
          over ? 'border-ink bg-well' : 'border-edge bg-mist hover:border-ink hover:bg-well',
        )}
      >
        {busy ? (
          <Koper mood="busy" className="size-10 shrink-0" />
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-paper shadow-card">
            <PaperclipIcon className="size-5" aria-hidden />
          </span>
        )}
        <span className="min-w-0" aria-live="polite">
          <span className="block font-semibold">
            {busy ? 'Reading your file' : 'Choose files'}
            {!busy && <span className="max-md:hidden">, drop them here or paste</span>}
          </span>
          <span className="block text-sm text-slate">
            {busy
              ? 'This can take up to half a minute. You can close this and come back.'
              : `PDF or photo, up to ${MAX_FILES} files of 10 MB and 20 pages`}
          </span>
        </span>
      </button>
      {uploads.some((u) => u.problem) && (
        <ul className="flex flex-col gap-1.5" aria-live="polite">
          {uploads
            .filter((u) => u.problem)
            .map((u) => (
              <li
                key={u.key}
                className="flex items-center gap-2 rounded-lg bg-stop-wash py-1.5 pr-1 pl-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{u.name}</span>
                  <span className="block text-sm text-stop">{u.problem}.</span>
                </span>
                <IconButton
                  size="sm"
                  label={`Remove ${u.name}`}
                  onClick={() => setUploads((all) => all.filter((x) => x.key !== u.key))}
                >
                  <XIcon weight="bold" />
                </IconButton>
              </li>
            ))}
        </ul>
      )}
      {proofs.isError ? (
        <LoadFailed what="Your booking files" onRetry={() => void proofs.refetch()} />
      ) : (
        <ProofList />
      )}
      <p className="text-sm text-slate">
        Google Vertex AI reads the file for you. Passport, ID and card numbers are never kept. Only
        you can open the file, and you can delete it at any time.
      </p>
      {itemId && (
        <Button
          variant="soft"
          className="self-start"
          onClick={() => openDialog({ kind: 'booked', itemId })}
        >
          Enter it by hand
        </Button>
      )}
    </div>
  );
}

type Standing = { text: string; tone: 'warn' | 'ok' | 'stop' | 'neutral' };
const REPLACED: Standing = { text: 'Replaced', tone: 'neutral' };
const READING: Standing = { text: 'Reading', tone: 'neutral' };
const STANDING: Record<string, Standing> = {
  uploaded: READING,
  validating: READING,
  extracting: READING,
  pending_confirmation: { text: 'Check it', tone: 'warn' },
  confirmed: { text: 'In your plan', tone: 'ok' },
  failed: { text: 'Not read', tone: 'stop' },
};

/** Every booking file of the trip and what it still needs. */
export function ProofList({ className }: { className?: string }) {
  const { id, doc } = useTrip();
  const { data: proofs } = useProofs(id);
  if (!proofs?.length) return null;
  return (
    <ul className={cx('divide-y divide-rule rounded-lg ring-1 ring-rule ring-inset', className)}>
      {proofs.map((proof) => {
        const standing =
          proof.status === 'confirmed' &&
          !Object.values(doc.bookings).some((b) => b.documentId === proof.id)
            ? REPLACED
            : STANDING[proof.status];
        return (
          <li key={proof.id}>
            <button
              type="button"
              onClick={() => openDialog({ kind: 'proof', proofId: proof.id })}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-mist focus-visible:-outline-offset-2"
            >
              {/\.pdf$/i.test(proof.fileName) ? (
                <FilePdfIcon className="size-5 shrink-0 text-slate" aria-hidden />
              ) : (
                <FileIcon className="size-5 shrink-0 text-slate" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">{proof.fileName}</span>
              {standing && <Tag tone={standing.tone}>{standing.text}</Tag>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// --- checking one file -----------------------------------------------------------------------------

function Review({ proof, itemId }: { proof: Proof; itemId: string | null }) {
  const { doc } = useTrip();
  const [side, setSide] = useState<'details' | 'file'>('details');
  const [page, setPage] = useState({ number: 1, at: 0 });
  const added = Object.values(doc.bookings).filter((b) => b.documentId === proof.id);
  const bookings = proof.extraction?.bookings ?? [];
  const show = (number: number) => {
    setPage((p) => ({ number, at: p.at + 1 }));
    setSide('file');
  };
  return (
    // Beside each other the file and the details scroll on their own, and the buttons stay below them.
    <div
      className={cx(
        'grid items-start gap-4 md:-mb-6 md:h-[calc(88dvh-5.75rem)] md:max-h-208 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-4',
        // With little to say about it, a file that cannot be shown needs no tall window.
        proof.status !== 'pending_confirmation' &&
          'md:has-data-unshown:mb-0 md:has-data-unshown:h-auto',
      )}
    >
      <Segmented
        label="Show"
        fill
        className="md:hidden"
        value={side}
        onChange={setSide}
        options={[
          { value: 'details', label: 'Details' },
          { value: 'file', label: 'Your file' },
        ]}
      />
      <ProofPages
        proofId={proof.id}
        name={proof.fileName}
        page={page}
        className={cx(
          'h-[56dvh] has-data-unshown:h-auto md:h-[calc(100%-1.5rem)]',
          side === 'details' && 'max-md:hidden',
        )}
      />
      <div
        className={cx(
          'min-w-0 md:-mr-6 md:h-full md:overflow-y-auto md:overscroll-contain md:pr-6 md:pl-0.5',
          side === 'file' && 'max-md:hidden',
        )}
      >
        {isBeingRead(proof) ? (
          <div role="status" className="flex items-center gap-3 rounded-lg bg-signal-wash p-3.5">
            <Koper mood="busy" className="size-11 shrink-0" />
            <p>This can take up to half a minute. You can close this and come back.</p>
          </div>
        ) : proof.status === 'failed' ? (
          <ByHand proof={proof} itemId={itemId} />
        ) : proof.status === 'confirmed' ? (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1.5">
              {added.map((b) => (
                <li key={b.id} className="flex items-center gap-2 rounded-lg bg-mist px-3 py-2">
                  <CheckCircleIcon weight="fill" className="size-4 text-ok" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-semibold">{b.title}</span>
                  {b.amountIdr !== null && <span>{formatIdr(b.amountIdr)}</span>}
                </li>
              ))}
            </ul>
            <DeleteFile proof={proof} />
          </div>
        ) : (
          bookings[added.length] && (
            <CheckBooking
              key={added.length}
              proof={proof}
              index={added.length}
              itemId={itemId}
              onPage={show}
            />
          )
        )}
      </div>
    </div>
  );
}

function DeleteFile({ proof }: { proof: Proof }) {
  const [sure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: () =>
      persistRemoval(() => data().proofs.remove({ proofId: proof.id }), 'NOT_FOUND'),
    onSuccess: (answer) => {
      if (answer) acceptTrip(answer.trip);
      queryClient.removeQueries({ queryKey: proofFileQuery(proof.id).queryKey });
      closeDialog();
      toast('File deleted');
      return reloadProofs(proof.tripId);
    },
    onError: (error) => toast({ tone: 'problem', message: errorText(error) }),
  });
  if (!sure) {
    return (
      <Button
        size="sm"
        variant="soft"
        className="self-start"
        icon={<TrashIcon weight="bold" />}
        onClick={() => setSure(true)}
      >
        Delete file
      </Button>
    );
  }
  return (
    <Notice
      tone="warn"
      role="alert"
      title="Delete this file for good?"
      action={
        <span className="flex gap-1.5">
          <Button
            size="sm"
            variant="danger"
            busy={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete file
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={remove.isPending}
            onClick={() => setSure(false)}
          >
            Keep it
          </Button>
        </span>
      }
    >
      What you confirmed from it stays in your plan.
    </Notice>
  );
}

/** The file stays in view while the traveler copies what could not be read. */
function ByHand({ proof, itemId }: { proof: Proof; itemId: string | null }) {
  const { doc } = useTrip();
  const items = Object.values(doc.items).filter((i) => i.type !== 'note');
  const [chosen, setChosen] = useState(itemId ?? '');
  const item = doc.items[chosen];
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="warn" title="Enter it by hand instead">
        {proof.failure ? `${PROOF_FAILURE[proof.failure]}. ` : ''}Your file stays here to look at.
      </Notice>
      <Field label="What is this booking for?">
        {(p) => (
          <Select {...p} value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="">Choose from your plan</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {item && <BookedForm key={item.id} item={item} checkId={null} attach={false} />}
      <DeleteFile proof={proof} />
    </div>
  );
}

interface Value {
  file: string;
  /** What the plan says now, when that is something else. */
  plan: string | null;
}
interface Row {
  label: string;
  values: Value[];
  page: number;
  /** Hard to read in the file. */
  unsure: boolean;
}

const day = (date: string) => `${weekday(date)} ${dayMonth(date)}`;

/** Every field that was read, next to the plan. */
function rowsOf(
  doc: TripDocument,
  booking: Extracted,
  items: Item[] | null,
  price: { read: number | null; plan: number | null },
): Row[] {
  const rows: Row[] = [];
  const value = (file: string, plan: string | null | undefined): Value => ({
    file,
    plan: plan && plan !== file ? plan : null,
  });
  const add = (label: string, page: number, values: Value[], field?: string) =>
    rows.push({
      label,
      values,
      page,
      unsure: field !== undefined && booking.lowConfidenceFields.includes(field),
    });
  const row = (
    label: string,
    page: number,
    file: string,
    plan: string | null | undefined,
    field?: string,
  ) => add(label, page, [value(file, plan)], field);
  const first =
    booking.segments[0]?.sourcePage ?? booking.stay?.sourcePage ?? booking.ride?.sourcePage ?? 1;
  const ref = items?.map((i) => bookingOf(doc, i)?.offerRef).find(Boolean);
  const offer = ref ? doc.offers[ref] : undefined;
  const old = items?.map((i) => bookingOf(doc, i)).find(Boolean) ?? null;
  const chosen = (i: number, carrier: string) => {
    const flight = offer && [...offer.outbound, ...offer.inbound][i];
    if (flight) return `${flight.carrier} ${flight.number ?? ''}`.trim();
    // Without the fare it came from, a booking still says whose flight it is.
    return isBooked(old) && !old!.title.includes(carrier) ? old!.title : null;
  };
  booking.segments.forEach((s, i) => {
    const item = items?.[i];
    // A flight reads as one thing: when it goes and which one it is.
    add(
      `${s.from} to ${s.to}`,
      s.sourcePage,
      [
        value(day(s.departDate), item?.startDate && day(item.startDate)),
        value(
          `${s.departTime} – ${s.arriveTime}`,
          item?.startTime && item.endTime && `${item.startTime} – ${item.endTime}`,
        ),
        value(`${s.carrier} ${s.number ?? ''}`.trim(), chosen(i, s.carrier)),
      ],
      'segments',
    );
  });
  if (booking.stay) {
    const { checkIn, checkOut, sourcePage } = booking.stay;
    const item = items?.[0];
    row('Name', sourcePage, booking.provider, item?.label, 'provider');
    row('Check-in', sourcePage, day(checkIn), item?.startDate && day(item.startDate), 'stay');
    if (booking.stay.checkInTime)
      row('Room ready', sourcePage, `From ${booking.stay.checkInTime}`, null);
    row('Check-out', sourcePage, day(checkOut), item?.endDate && day(item.endDate), 'stay');
  }
  if (booking.ride) {
    const { from, to, departDate, departTime, arriveTime, sourcePage } = booking.ride;
    const item = items?.[0];
    add(
      `${from} to ${to}`,
      sourcePage,
      [
        value(day(departDate), item?.startDate && day(item.startDate)),
        value(
          arriveTime ? `${departTime} – ${arriveTime}` : departTime,
          item?.startTime && arriveTime && item.endTime
            ? `${item.startTime} – ${item.endTime}`
            : item?.startTime,
        ),
        value(booking.provider, null),
      ],
      'segments',
    );
  }
  if (booking.passengers !== null) {
    const people = computeLedger(doc).travelers;
    row(
      'Travelers',
      first,
      plural(booking.passengers, 'traveler'),
      plural(people, 'traveler'),
      'passengers',
    );
  }
  if (price.read !== null) {
    const plan = price.plan === null ? null : formatIdr(price.plan);
    row('Price', first, formatIdr(price.read), plan, 'total');
  }
  if (booking.confirmationMasked) row('Booking code', first, booking.confirmationMasked, null);
  return rows;
}

const UNSURE: Record<string, string> = {
  total: 'the price',
  passengers: 'the number of travelers',
  provider: 'the name',
  segments: 'the times',
  stay: 'the dates',
};
const list = new Intl.ListFormat('en-GB');

function CheckBooking({
  proof,
  index,
  itemId,
  onPage,
}: {
  proof: Proof;
  index: number;
  itemId: string | null;
  onPage: (page: number) => void;
}) {
  const { id, doc } = useTrip();
  const bookings = proof.extraction!.bookings;
  const booking = bookings[index]!;
  const slots = booking.segments.length || 1;
  const type = booking.segments.length
    ? 'flight'
    : booking.stay
      ? 'stay'
      : booking.ride
        ? 'transfer'
        : null;
  const candidates = Object.values(doc.items).filter((i) =>
    type ? i.type === type : i.type !== 'note' && i.type !== 'flight' && i.type !== 'stay',
  );
  const [itemIds, setItemIds] = useState<string[] | null>(() => {
    // Looked up now: the plan can have other dates than when the file was read.
    const matches = matchProofItems(doc, booking);
    // The stop this file was added from comes first.
    const from = itemId && candidates.some((i) => i.id === itemId) ? [itemId] : [];
    return proofItems(doc, booking, [...from, ...matches.filter((m) => m !== itemId)]);
  });
  const isIdr = booking.currency === 'IDR' || booking.currency === null;
  const read = isIdr && booking.total !== null ? Math.round(booking.total) : null;
  const amount = useAmount(read, 0);
  const [status, setStatus] = useState<Exclude<PaymentStatus, 'unbooked'> | null>(
    booking.paymentStatus === 'paid' || booking.paymentStatus === 'booked_pay_later'
      ? booking.paymentStatus
      : null,
  );
  const [checked, setChecked] = useState(false);
  const [tried, setTried] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  const items = itemIds?.map((i) => doc.items[i]!).filter(Boolean) ?? null;
  const old = items?.map((i) => bookingOf(doc, i)).find(Boolean) ?? null;
  const { left, bookingId: replaced } = coveredBooking(doc, itemIds ?? []);
  // Booked together with stops that are not in this file, so that booking stays.
  const shared = old && !replaced ? old : null;
  const together = Object.values(doc.items).filter(
    (i) => shared && i.bookingId === shared.id && !itemIds?.includes(i.id),
  );
  const elsewhere = flightsElsewhere(doc, booking);
  const rows = rowsOf(doc, booking, items, {
    read,
    plan: shared ? null : (old?.amountIdr ?? null),
  });
  const differs = (r: Row) => r.values.some((v) => v.plan !== null);
  const differing = rows.filter(differs).length;
  const look = rows.filter((r) => differs(r) || r.unsure);
  const same = rows.filter((r) => !differs(r) && !r.unsure);
  const unsure = booking.lowConfidenceFields.map((f) => UNSURE[f] ?? f);
  const [from, to] = [
    booking.segments[0]?.departDate ?? booking.stay?.checkIn ?? booking.ride?.departDate,
    booking.segments.at(-1)?.departDate ?? booking.stay?.checkOut ?? booking.ride?.departDate,
  ];
  const [start, end] = [doc.days[0]?.date, doc.days.at(-1)?.date];
  const outside =
    from && to && start && end && (from < start || to > end)
      ? { startDate: from, endDate: to }
      : null;
  const unknown = booking.segments
    .flatMap((s) => [s.from, s.to])
    .find((code) => airportZone(code) === null);
  const input = {
    paymentStatus: status ?? ('paid' as const),
    itemIds,
    amountIdr: amount.value !== null && amount.value !== read ? amount.value : null,
  };
  const ops = useMemo(() => {
    try {
      return proofConfirmOps(doc, booking, {
        ...input,
        documentId: proof.id,
        newId: () => newId('preview'),
      });
    } catch (error) {
      if (error instanceof SnaptripError) return null;
      throw error;
    }
  }, [doc, booking, proof.id, status, itemIds, input.amountIdr]);

  // Pressed again after a lost answer it is the same confirmation, and not a second one.
  const attempt = useRef({ key: '', id: '' });
  const confirm = useMutation({
    mutationFn: async () => {
      const key = JSON.stringify([proof.id, index, input]);
      if (attempt.current.key !== key) attempt.current = { key, id: newId('proof') };
      const mutation = attempt.current.id;
      const baseVersion = await savedVersion(id);
      const result = await persist(() =>
        data().proofs.confirm({
          proofId: proof.id,
          bookingIndex: index,
          ...input,
          clientMutationId: mutation,
          baseVersion,
        }),
      );
      if (result.status === 'error')
        throw new SnaptripError(result.error.code, result.error.message);
      acceptTrip(result.trip);
      if (result.status === 'conflict') {
        throw new SnaptripError(
          'CONFLICT',
          'Your plan changed in another window. Check this again',
        );
      }
      return mutation;
    },
    onSuccess: async (mutation) => {
      rememberEdit(id, mutation, `Booking of ${booking.provider}`);
      const takeBack = undoLast(id);
      const more = index + 1 < bookings.length;
      toast({
        key: 'trip',
        message: `${booking.provider} is in your plan and locked`,
        action: { label: 'Undo', run: () => void takeBack() },
      });
      // The next booking of the file takes this one's place by itself.
      if (!more) closeDialog();
      await reloadProofs(id);
    },
  });
  const discard = useMutation({
    mutationFn: () => persist(() => data().proofs.discard({ proofId: proof.id })),
    onSuccess: (gone) => {
      keepProof(gone);
      closeDialog();
      toast(
        gone.status === 'discarded'
          ? 'File not used'
          : index
            ? 'The rest of this file was left out'
            : 'This file is in your plan already',
      );
    },
    onError: (error) => toast({ tone: 'problem', message: errorText(error) }),
  });
  const save = () => {
    setTried(true);
    if (amount.value === null && (!amount.empty || read !== null)) return amount.fail();
    if (!status || (unsure.length > 0 && !checked)) {
      requestAnimationFrame(() =>
        form.current?.querySelector('[data-open]')?.scrollIntoView({ block: 'center' }),
      );
      return;
    }
    if (!confirm.isPending) confirm.mutate();
  };

  return (
    <div ref={form} className="flex flex-col gap-3 md:min-h-full">
      {bookings.length > 1 && (
        <p className="font-semibold">
          Booking {index + 1} of {bookings.length}: {booking.provider}
        </p>
      )}
      {proof.duplicateOf && (
        <Notice tone="warn" title="You added this file before">
          It is the same as {proof.duplicateOf}. Confirming it again could count the cost twice.
        </Notice>
      )}

      {elsewhere && (
        <Notice tone="warn" title={`These flights go to ${elsewhere}`}>
          {`Your trip is to ${list.format(doc.brief.destinations.value)}. Check that this is the right file, or leave it out.`}
        </Notice>
      )}
      {outside && !elsewhere && (
        <Notice
          tone="warn"
          title={`This booking is for ${dateSpan(outside.startDate, outside.endDate)}`}
          {...(outside.startDate < outside.endDate && {
            action: (
              <Button size="sm" onClick={() => openDialog({ kind: 'brief', dates: outside })}>
                Use these dates
              </Button>
            ),
          })}
        >
          {`Your trip is ${dateSpan(doc.days[0]!.date, doc.days.at(-1)!.date)}. The file stays here until you come back to it.`}
        </Notice>
      )}
      {left.length > 0 && (
        <Notice title={`${list.format(left.map((i) => i.label))} stays to book`}>
          It is not in this file, so it needs a price of its own.
        </Notice>
      )}
      {shared && (
        <Notice tone="warn" title={`${shared.title} is already booked`}>
          {`It also pays for ${list.format(together.map((i) => i.label))}, so it stays and this file becomes a booking of its own. If its price is part of ${formatIdr(shared.amountIdr ?? 0)}, enter 0.`}
        </Notice>
      )}
      {old && !shared && isBooked(old) && old.documentId !== proof.id && (
        <Notice
          tone="warn"
          title={`${old.title} is already booked`}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setItemIds(null);
                confirm.reset();
              }}
            >
              Add as another booking
            </Button>
          }
        >
          Confirming replaces its price, times and file with this one.
        </Notice>
      )}
      {items && !look.length && (
        <p className="flex items-center gap-1.5 font-semibold">
          <CheckCircleIcon weight="fill" className="size-4 text-ok" aria-hidden />
          Everything matches your plan
        </p>
      )}
      {look.length > 0 && (
        <section aria-label="Details to check">
          <h3 className="font-semibold">
            {differing
              ? `${plural(differing, 'detail')} ${differing === 1 ? 'differs' : 'differ'} from your plan`
              : `${plural(look.length, 'detail')} to check`}
          </h3>
          {unsure.length > 0 && (
            <p className="mt-0.5 text-sm text-slate">
              Compare {list.format(unsure)} with your file. That part was hard to read.
              {booking.lowConfidenceFields.includes('passengers') &&
                ' Your plan keeps the number in its trip details.'}
            </p>
          )}
          <Rows rows={look} onPage={onPage} />
        </section>
      )}
      {same.length > 0 && (
        <details open={!items}>
          <summary className="cursor-pointer text-sm font-medium text-slate hover:text-ink">
            {look.length
              ? `${plural(same.length, 'other detail')} read from the file`
              : `${plural(same.length, 'detail')} read from the file`}
          </summary>
          <Rows rows={same} onPage={onPage} />
        </details>
      )}

      <Target
        doc={doc}
        booking={booking}
        slots={slots}
        candidates={candidates}
        value={itemIds}
        onChange={(ids) => {
          setItemIds(ids);
          // What was wrong with the last choice says nothing about this one.
          confirm.reset();
        }}
      />

      <div>
        {!isIdr && booking.total !== null && (
          <Notice tone="warn" className="mb-2">
            The file says {booking.currency} {booking.total}. Enter what it cost in rupiah, or leave
            it empty and add it later.
          </Notice>
        )}
        <AmountField label="Total price for everyone" {...amount.field} />
        {!isIdr &&
          old?.amountIdr != null &&
          amount.value !== null &&
          amount.value !== old.amountIdr && (
            <p className="mt-1 text-sm text-slate">
              Your plan says {formatIdr(old.amountIdr)} now.
            </p>
          )}
      </div>

      <fieldset data-open={status ? undefined : ''}>
        <legend className="text-sm font-semibold">Is it paid?</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <ChoiceCard
            name="proof-status"
            checked={status === 'paid'}
            invalid={tried && !status}
            onChange={() => setStatus('paid')}
          >
            <span className="font-semibold">Paid</span>
          </ChoiceCard>
          <ChoiceCard
            name="proof-status"
            checked={status === 'booked_pay_later'}
            invalid={tried && !status}
            onChange={() => setStatus('booked_pay_later')}
          >
            <span className="font-semibold">Pay later</span>
          </ChoiceCard>
        </div>
        {!status && (
          <p className={cx('mt-1.5 text-sm', tried ? 'text-stop' : 'text-slate')}>
            The file does not say so. Choose one.
          </p>
        )}
      </fieldset>

      {unsure.length > 0 && (
        <div
          data-open={checked ? undefined : ''}
          className={cx(
            'rounded-lg bg-warn-wash px-3 py-2.5',
            tried && !checked && 'ring-2 ring-stop ring-inset',
          )}
        >
          <Checkbox
            label={`I compared ${list.format(unsure)} with the file`}
            checked={checked}
            onChange={setChecked}
          />
          {tried && !checked && (
            <p role="alert" className="mt-1.5 text-sm text-stop">
              Compare them first, then tick this.
            </p>
          )}
        </div>
      )}
      {unknown ? (
        <Notice tone="stop" title={`Snaptrip does not know the airport ${unknown}`}>
          Its time zone is needed for the schedule. Enter this booking by hand on the flight itself.
        </Notice>
      ) : (
        ops && <Impact ops={ops} />
      )}
      <div className="sticky -bottom-5 -mx-4 -mb-5 flex flex-wrap gap-2 foot bg-paper px-4 pt-3 pb-4 md:bottom-0 md:mx-0 md:mt-auto md:mb-0 md:px-0">
        {/* With the button that was pressed, which on a phone is far below the rest. */}
        {confirm.isError && (
          <p role="alert" className="basis-full text-sm font-medium text-stop">
            {errorSentence(confirm.error)}
          </p>
        )}
        <Button
          variant={proof.duplicateOf ? 'primary' : 'soft'}
          busy={discard.isPending}
          onClick={() => discard.mutate()}
        >
          {index ? 'Leave this one out' : 'Do not use it'}
        </Button>
        <Button
          className="flex-1"
          variant={proof.duplicateOf ? 'soft' : 'primary'}
          disabled={!!unknown}
          busy={confirm.isPending}
          onClick={save}
        >
          {itemIds ? 'Update my plan' : 'Add to my plan'}
        </Button>
      </div>
    </div>
  );
}

function Rows({ rows, onPage }: { rows: Row[]; onPage: (page: number) => void }) {
  return (
    <dl className="mt-1.5 divide-y divide-rule rounded-lg bg-mist">
      {rows.map((r) => {
        const old = r.values.flatMap((v) => v.plan ?? []);
        return (
          <div key={r.label} className="px-3 py-2">
            <dt className="flex items-baseline gap-2 text-sm text-slate">
              <span className="min-w-0 flex-1">
                {r.label}
                {r.unsure && <span className="ml-1.5 font-medium text-warn">hard to read</span>}
              </span>
              <button
                type="button"
                onClick={() => onPage(r.page)}
                className="hit shrink-0 rounded-full text-xs whitespace-nowrap underline decoration-ink/25 underline-offset-2 hover:text-ink"
              >
                <span className="sr-only">{r.label}: show </span>page {r.page}
              </button>
            </dt>
            <dd>
              {r.values.map((v, i) => (
                <span key={v.file}>
                  {i > 0 && ', '}
                  <span className={cx('inline-block', (v.plan || !old.length) && 'font-semibold')}>
                    {v.file}
                  </span>
                </span>
              ))}
            </dd>
            {old.length > 0 && (
              <dd className="text-sm text-slate">
                <span className="sr-only">Your plan says </span>
                <span className="line-through decoration-ink/35">{old.join(', ')}</span>
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

/** Which stops of the plan the booking belongs to, or that it is new. */
function Target({
  doc,
  booking,
  slots,
  candidates,
  value,
  onChange,
}: {
  doc: TripDocument;
  booking: Extracted;
  slots: number;
  candidates: Item[];
  value: string[] | null;
  onChange: (value: string[] | null) => void;
}) {
  if (candidates.length < slots) {
    return (
      <p className="text-sm text-slate">
        Your plan has nothing like this yet, so it is added as{' '}
        {slots === 1 ? 'a new stop' : `${slots} new stops`}.
      </p>
    );
  }
  const option = (item: Item) => {
    const at = doc.days.findIndex((d) => d.id === item.dayId) + 1;
    return `${item.label}${at ? `, day ${at}` : ''}`;
  };
  return (
    <div
      className={cx('grid gap-2', slots === 2 && 'sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2')}
    >
      {Array.from({ length: slots }, (_, slot) => {
        const segment = booking.segments[slot];
        return (
          <Field
            key={slot}
            label={slots > 1 && segment ? `${segment.from} to ${segment.to} is` : 'This is'}
          >
            {(p) => (
              <Select
                {...p}
                value={value?.[slot] ?? ''}
                onChange={(e) => {
                  if (!e.target.value) return onChange(null);
                  // One stop cannot stand for two flights, so a taken one swaps places.
                  const free = candidates.map((c) => c.id);
                  const next = value ? [...value] : [];
                  const before = next[slot];
                  const other = next.indexOf(e.target.value);
                  next[slot] = e.target.value;
                  if (other >= 0 && other !== slot && before) next[other] = before;
                  for (let i = 0; i < slots; i++) {
                    next[i] ??= free.find((id) => !next.includes(id))!;
                  }
                  onChange(next);
                }}
              >
                <option value="">
                  {slots > 1 ? `New, add all ${slots}` : 'New, not in my plan yet'}
                </option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {option(c)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        );
      })}
    </div>
  );
}
