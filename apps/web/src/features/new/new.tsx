import { countryIn, KNOWN_PLACES, MAX_SETUP_DAYS, placeName, setupPrompt } from '@snaptrip/shared';
import { ArrowLeftIcon, CalendarBlankIcon, CaretDownIcon, UsersIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { errorText } from '../../lib/data/client.js';
import { mediaUrl } from '../../lib/data/media.js';
import { addDays, dateSpan, plural, shortIdr, shortSpan } from '../../lib/format.js';
import { useMediaQuery, useTitle } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { TripCalendar } from '../../ui/calendar.js';
import { Combobox } from '../../ui/combobox.js';
import { cx } from '../../ui/cx.js';
import { Fit } from '../../ui/fit.js';
import { Notice } from '../../ui/feedback.js';
import { CountField, Field, Select, Textarea } from '../../ui/fields.js';
import { Reveal } from '../../ui/motion.js';
import { Obj } from '../../ui/objects.js';
import { Picker } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { INTERESTS } from '../explore/interests.js';
import { usePlacePhoto, usePopularPlaces } from '../explore/queries.js';
import { MODE_LABELS, ORIGINS, today } from '../remix/setup.js';
import { PACES } from '../trip/brief.js';
import { keepLook } from '../trip/opening.js';
import { BudgetField } from './budget.js';
import { budgetOf, peopleIn, setupOf, useNewTrip, type Draft } from './draft.js';
import { Outline, tripName } from './outline.js';
import { useStartTrip } from './start.js';

const FORM = 'new-trip';
/** From here on the outline stands beside the form, and no bar is needed for the button. */
const WIDE = '(min-width: 64rem)';

/** Says where, when, with whom and for how much. Koper works out the rest. */
export default function NewTripPage() {
  useTitle('New trip');
  const { draft, set, clear } = useNewTrip();
  const [tried, setTried] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  // A draft from last week may start on a day that has passed.
  const shown: Draft =
    draft.startDate && draft.startDate < today() ? { ...draft, startDate: '' } : draft;
  const where = shown.where.trim();
  const people = peopleIn(shown);
  const budget = budgetOf(shown.budget, people);
  // An amount that needs another look is not a budget yet.
  const known = budget.error ? null : budget.idr;
  // Half a word is no name for a trip, so it waits for a known place or the end of the typing.
  const [typing, setTyping] = useState(false);
  // A country is no place to stay in either. The page asks for a part of it.
  const country = countryIn(where) ?? (where ? null : countryIn(shown.country));
  const place = country || (typing && !nameOf(where)) ? '' : placeName(where);
  const photo = usePlacePhoto(nameOf(place) ?? (place || undefined)) ?? null;

  const { start, busy, error } = useStartTrip({
    returnTo: '/new',
    onStarted: clear,
    onLeave: () =>
      keepLook({
        title: tripName(place, shown.days),
        place,
        photo,
        open: !shown.startDate && !shown.origin.trim(),
      }),
  });

  const wide = useMediaQuery(WIDE);

  const submit = () => {
    if (busy) return;
    setTried(true);
    if (!where || country || budget.error) {
      requestAnimationFrame(() => {
        const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        first?.focus({ preventScroll: true });
        first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }
    const setup = setupOf(shown);
    start({ prompt: setupPrompt(setup), setup });
  };
  const action = (
    <>
      {error && (
        <Notice tone="stop" role="alert" className="mb-2.5">
          {errorText(error)} Nothing you filled in is lost.
        </Notice>
      )}
      <Button type="submit" form={FORM} size="lg" busy={busy} className="w-full">
        <span className="truncate">
          {!place
            ? 'Plan this trip'
            : place.length > 18
              ? // The outline says the rest. Half a name on a button says less than none.
                `Plan ${plural(shown.days, 'day')}`
              : `Plan ${tripName(place, shown.days)}`}
        </span>
      </Button>
    </>
  );

  const outline = (
    <Outline
      draft={{ ...shown, where: place }}
      budgetIdr={known}
      photo={photo}
      moving={busy}
      action={wide ? action : null}
    />
  );

  return (
    <div className="page pt-3 md:pt-6">
      <header className="flex items-start gap-1.5 md:gap-2.5">
        <Back />
        <div className="min-w-0">
          <h1 className="display text-2xl leading-9 md:text-3xl md:leading-9.5">
            Where are you going?
          </h1>
          <p className="text-slate">
            Only the place is needed. Koper works out what you leave open.
          </p>
        </div>
      </header>
      <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-3 md:mt-5 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem]">
        <form
          id={FORM}
          ref={form}
          noValidate
          // What is changed after the request has left would be lost.
          inert={busy}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex min-w-0 flex-col gap-4 rounded-2xl bg-paper p-4 shadow-card sm:p-5 lg:col-start-1 lg:row-start-1"
        >
          <Where
            value={shown.where}
            country={country}
            error={
              tried && country
                ? `Choose a place in ${country.name}`
                : tried && !where
                  ? 'Add a city or an island'
                  : undefined
            }
            onChange={(next) => set({ where: next })}
            onTyping={setTyping}
            onDone={() => {
              if (country) submit();
              else form.current?.querySelector<HTMLElement>('[data-next=where]')?.focus();
            }}
          />
          {/* It opens under the field, so the field stays under the thumb that chose the place. */}
          {!wide && <Reveal open={place !== ''}>{outline}</Reveal>}
          <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_8.5rem_minmax(0,1fr)]">
            <When draft={shown} onChange={(startDate) => set({ startDate })} />
            <CountField
              label="How long"
              unit="days"
              min={1}
              max={MAX_SETUP_DAYS}
              value={shown.days}
              text={plural(shown.days, 'day')}
              onChange={(days) => set({ days })}
            />
            <Who draft={shown} onChange={set} />
          </div>
          <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
            <BudgetField
              value={shown.budget}
              people={people}
              tried={tried}
              placeholder="e.g. 8,5jt"
              onChange={(next) => set({ budget: next })}
            />
            <Field label="Leaving from">
              {(p) => (
                <Combobox
                  {...p}
                  value={shown.origin}
                  onChange={(origin) => set({ origin })}
                  onDone={() =>
                    form.current?.querySelector<HTMLElement>('[data-next=origin]')?.focus()
                  }
                  options={ORIGIN_OPTIONS}
                  maxLength={100}
                  placeholder="e.g. Jakarta"
                />
              )}
            </Field>
          </div>
          <hr className="border-rule" />
          <Likes value={shown.likes} onChange={(likes) => set({ likes })} />
          <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Pace</span>
              <Segmented
                label="Pace"
                fill
                size="lg"
                value={shown.pace}
                options={PACE_OPTIONS}
                onChange={(pace) => set({ pace })}
              />
            </div>
            <Field label="Getting around">
              {(p) => (
                <Select
                  {...p}
                  value={shown.mode}
                  onChange={(e) => set({ mode: e.target.value as Draft['mode'] })}
                >
                  {Object.entries(MODE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Anything else?">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={1000}
                className="field-sizing-content max-h-40 min-h-16!"
                placeholder="e.g. no early mornings, a hotel near Ubud"
                value={shown.note}
                onChange={(e) => set({ note: e.target.value })}
              />
            )}
          </Field>
        </form>
        <div className="min-w-0 max-lg:hidden lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
          {wide && outline}
          <p className="mt-2.5 text-center text-sm text-slate">
            Nothing is booked. You can change everything later.
          </p>
        </div>
      </div>
      <div className="foot pb-safe fixed inset-x-0 bottom-0 z-30 bg-paper px-4 pt-3 lg:hidden">
        <div className="mx-auto max-w-160">
          <p className="mb-2 truncate text-center text-xs text-slate">
            {[
              plural(shown.days, 'day'),
              plural(people, 'person', 'people'),
              known !== null && `${shortIdr(known)} for everyone`,
              shown.origin.trim() && `from ${placeName(shown.origin)}`,
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
          {action}
        </div>
      </div>
    </div>
  );
}

const PACE_OPTIONS = (Object.keys(PACES) as Draft['pace'][]).map((value) => ({
  value,
  label: PACES[value],
}));
const ORIGIN_OPTIONS = ORIGINS.map((value) => ({ value }));
/** A known place however it was typed, so its photo does not wait for a pause. */
const nameOf = (text: string) =>
  KNOWN_PLACES.find((p) => p.name.toLowerCase() === text.toLowerCase())?.name;

/** Leads to the page the traveler came from, or to their trips after a reload. */
function Back() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return (
    <Link
      to="/trips"
      onClick={(e) => {
        if (key === 'default' || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        void navigate(-1);
      }}
      aria-label="Back"
      title="Back"
      className="hit -ml-2.5 grid size-9.5 shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/6"
    >
      <ArrowLeftIcon weight="bold" className="size-4.5" aria-hidden />
    </Link>
  );
}

function Where({
  value,
  country,
  error,
  onChange,
  onTyping,
  onDone,
}: {
  value: string;
  /** Named instead of a place in it. */
  country: ReturnType<typeof countryIn>;
  error: string | undefined;
  onChange: (value: string) => void;
  onTyping: (typing: boolean) => void;
  /** Enter on an answer leads on to the next question. */
  onDone: () => void;
}) {
  const popular = usePopularPlaces();
  const photoOf = (name: string) => popular?.find((p) => p.name === name)?.photo;
  const chosen = nameOf(value.trim());
  const names = country?.places ?? popular?.slice(0, 8).map((p) => p.name);
  const thumb = (name: string, className: string) => {
    const photo = photoOf(name);
    return photo ? (
      <img
        src={mediaUrl(photo.url)}
        alt=""
        className={cx('shrink-0 animate-fade object-cover', className)}
      />
    ) : (
      <span className={cx('grid shrink-0 place-items-center bg-well', className)}>
        <Obj name="map" className="size-[72%]" />
      </span>
    );
  };
  return (
    <div className="group/where flex flex-col gap-2.5">
      <div
        onFocus={() => onTyping(true)}
        onBlur={() => {
          onTyping(false);
          if (value !== placeName(value)) onChange(placeName(value));
        }}
      >
        <Field
          label="City or island"
          hint={country ? `Which part of ${country.name}?` : undefined}
          error={error}
        >
          {(p) => (
            <Combobox
              {...p}
              value={value}
              onChange={(next) => {
                // The page can open with the focus already here, without an event that says so.
                onTyping(true);
                onChange(next);
              }}
              onDone={onDone}
              options={KNOWN_PLACES.map(({ name, country }) => ({
                value: name,
                detail: country,
                art: thumb(name, 'size-7 rounded-sm'),
              }))}
              start={thumb(chosen ?? '', 'size-9 rounded-sm')}
              waits
              maxLength={100}
              placeholder="e.g. Bali"
              // On phones the keyboard would cover the page before it has been seen.
              autoFocus={!value && matchMedia('(pointer: fine)').matches}
              inputClassName="h-12! text-lg! font-medium placeholder:font-normal"
            />
          )}
        </Field>
      </div>
      <div
        role="group"
        aria-label={country ? `Places in ${country.name}` : 'Popular places'}
        // As wide as the suggestions while those lie over it, so nothing looks out beside them.
        className="rail -mx-4 flex gap-1.5 overflow-x-auto px-4 py-0.5 group-has-[[aria-expanded=true]]/where:mx-0 group-has-[[aria-expanded=true]]/where:px-0 sm:-mx-5 sm:px-5"
      >
        {!names
          ? Array.from({ length: 5 }, (_, i) => (
              <span
                key={i}
                aria-hidden
                className="h-9 w-24 shrink-0 animate-breathe rounded-full bg-well"
              />
            ))
          : names.map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === chosen}
                onClick={() => onChange(name)}
                // A mouse cannot push the row along, so there it has only what fits.
                className={cx(
                  i > 3 && 'lg:max-xl:hidden',
                  i > 5 && 'xl:hidden',
                  'hit flex h-9 shrink-0 items-center gap-2 rounded-full bg-well pr-3.5 pl-1 text-sm font-medium transition-[background-color,color,scale] duration-150 hover:bg-rule active:scale-[0.97] aria-pressed:bg-ink aria-pressed:text-white',
                )}
              >
                {thumb(name, 'size-7 rounded-full')}
                {name}
              </button>
            ))}
      </div>
    </div>
  );
}

const opener =
  'flex h-10 w-full items-center gap-2 rounded-md bg-paper px-3 text-left ring-1 ring-edge transition-[box-shadow] duration-150 ring-inset hover:ring-slate aria-expanded:ring-2 aria-expanded:ring-ink';

function When({ draft, onChange }: { draft: Draft; onChange: (startDate: string) => void }) {
  const wide = useMediaQuery(WIDE);
  const [open, setOpen] = useState(false);
  const { startDate, days } = draft;
  const last = startDate && addDays(startDate, days - 1);
  const text = startDate ? dateSpan(startDate, last) : 'Any dates';
  return (
    <Field label="When">
      {(p) => (
        <Picker
          open={open}
          onOpenChange={setOpen}
          label="Choose the first day"
          foot={!wide}
          trigger={
            <button
              id={p.id}
              data-next="where"
              type="button"
              aria-label={`When: ${text}`}
              className={opener}
            >
              <CalendarBlankIcon
                className="size-4 shrink-0 text-slate max-[24rem]:hidden"
                aria-hidden
              />
              <Fit
                texts={startDate ? [text, shortSpan(startDate, last)] : [text]}
                className={cx('flex-1', !startDate && 'text-slate')}
              />
              <CaretDownIcon weight="bold" className="size-3 shrink-0 text-slate" aria-hidden />
            </button>
          }
          actions={(size) => (
            <Button
              size={size}
              variant="quiet"
              disabled={!startDate}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              Any dates
            </Button>
          )}
        >
          <TripCalendar
            start={startDate || null}
            near={draft.around || null}
            days={days}
            min={today()}
            onPick={(date) => onChange(date)}
          />
        </Picker>
      )}
    </Field>
  );
}

/** One field for the whole group. Most trips never have to open it. */
function Who({ draft, onChange }: { draft: Draft; onChange: (patch: Partial<Draft>) => void }) {
  const wide = useMediaQuery(WIDE);
  const [open, setOpen] = useState(false);
  const { adults, children, infants } = draft;
  const text = [
    plural(adults, 'adult'),
    children > 0 && plural(children, 'child', 'children'),
    infants > 0 && plural(infants, 'infant'),
  ]
    .filter(Boolean)
    .join(', ');
  const all = plural(peopleIn(draft), 'person', 'people');
  return (
    <div className="max-sm:col-span-2">
      <Field label="Who">
        {(p) => (
          <Picker
            open={open}
            onOpenChange={setOpen}
            label="Who is going"
            align="end"
            foot={!wide}
            trigger={
              <button
                id={p.id}
                type="button"
                aria-label={`Who: ${children || infants ? `${all}, ` : ''}${text}`}
                className={opener}
              >
                <UsersIcon className="size-4 shrink-0 text-slate max-[24rem]:hidden" aria-hidden />
                <Fit texts={[text, all]} className="flex-1" />
                <CaretDownIcon weight="bold" className="size-3 shrink-0 text-slate" aria-hidden />
              </button>
            }
          >
            <CountField
              row
              label="Adults"
              hint="12 and older"
              min={1}
              max={9}
              value={adults}
              onChange={(adults) => onChange({ adults })}
            />
            <CountField
              row
              label="Children"
              hint="2 to 11"
              min={0}
              max={8}
              value={children}
              onChange={(children) => onChange({ children })}
            />
            <CountField
              row
              label="Infants"
              hint="Under 2, on a lap"
              min={0}
              max={4}
              value={infants}
              onChange={(infants) => onChange({ infants })}
            />
          </Picker>
        )}
      </Field>
    </div>
  );
}

function Likes({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="pb-1.5 text-sm font-semibold">What you like</legend>
      <div className="flex flex-wrap gap-1.5">
        {INTERESTS.map(({ tag, label, icon }, i) => {
          const on = value.includes(tag);
          return (
            <button
              key={tag}
              data-next={i ? undefined : 'origin'}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((t) => t !== tag) : [...value, tag])}
              className="hit flex h-9 items-center gap-1.5 rounded-full bg-well pr-3 pl-1.5 text-sm font-medium transition-[background-color,color,scale] duration-150 hover:bg-rule active:scale-[0.97] aria-pressed:bg-ink aria-pressed:text-white"
            >
              <Obj name={icon} className="size-5" />
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
