import {
  BedIcon,
  BookmarkSimpleIcon,
  CopyIcon,
  DotsThreeIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { EmptyState, LoadFailed, Notice, Skeleton } from '../../ui/feedback.js';
import {
  Checkbox,
  ChoiceCard,
  Field,
  Input,
  Select,
  Stepper,
  Switch,
  Textarea,
} from '../../ui/fields.js';
import { formatIdr } from '../../lib/format.js';
import { DayBlocks, DayHeader, RideRow, StopNumber, StopRow } from '../../ui/day.js';
import { Koper } from '../../ui/koper.js';
import { MoneyPanel, MoneyStrip } from '../../ui/money.js';
import { objectFor, ObjTile, OBJECT_NAMES } from '../../ui/objects.js';
import { Dialog, Menu, MenuItem, MenuRule, Popover } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { Tag } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';

/** Living reference for docs/design/DESIGN.md. Development builds only. */
export default function KitPage() {
  const [tab, setTab] = useState<'map' | 'budget' | 'assistant'>('map');
  const [adults, setAdults] = useState(2);
  const [on, setOn] = useState(true);
  const [open, setOpen] = useState(false);
  return (
    <div className="mx-auto flex max-w-[76rem] flex-col gap-7 px-4 py-6 md:px-8">
      <h1 className="display text-4xl">Snaptrip kit</h1>

      <Block title="Day colours">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <div key={n} className={cx(dayClass(n), 'tinted rounded-xl p-3.5 text-deep')}>
              <div className="display text-2xl">Day {n}</div>
              <div className="mt-4 flex gap-1.5">
                <StopNumber>1</StopNumber>
                <span className="size-4.5 rounded-full bg-line" />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 rounded-xl bg-paper shadow-card p-5 md:grid-cols-3">
          <DayBlocks stops={[4, 3, 2]} />
          <DayBlocks stops={[3, 4, 4, 3, 2]} />
          <DayBlocks stops={[4, 3, 4, 3, 4, 3, 4, 2]} />
        </div>
      </Block>

      <Block title="Koper">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(['ready', 'busy', 'happy', 'asking', 'worried'] as const).map((mood) => (
            <div
              key={mood}
              className="flex flex-col items-center gap-2 rounded-xl bg-paper shadow-card p-5"
            >
              <Koper mood={mood} className="size-14" />
              <span className="font-semibold">{mood}</span>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Objects">
        <div className="grid grid-cols-4 gap-3 rounded-xl bg-paper shadow-card p-5 sm:grid-cols-7">
          {OBJECT_NAMES.map((name, i) => (
            <ObjTile
              key={name}
              name={name}
              className={cx(dayClass((i % 7) + 1), 'aspect-square rounded-lg')}
            />
          ))}
        </div>
      </Block>

      <Block title="Type">
        <div className="grid gap-6 rounded-xl bg-paper shadow-card p-6 lg:grid-cols-2">
          <div className="flex flex-col gap-3">
            <p className="display text-5xl">Get the days, the rides and the budget</p>
            <p className="display text-3xl">Day 2, Saturday 13 February</p>
            <p className="display text-2xl">Rp 6.420.000</p>
          </div>
          <div className="flex max-w-prose flex-col gap-2">
            <p className="text-lg">
              Leave the hotel by 08:15 to reach the temple before the tour buses.
            </p>
            <p>
              Snaptrip builds the days, the rides between them and the budget in rupiah. Change
              anything and the rest follows.
            </p>
            <p className="text-sm text-slate">Estimated fare for the whole group, not a quote</p>
            <p className="text-xs text-slate">Google Maps</p>
          </div>
        </div>
      </Block>

      <Block title="Actions">
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-paper shadow-card p-5">
          <Button size="lg">Plan this trip</Button>
          <Button>Use this fare</Button>
          <Button variant="soft" icon={<PlusIcon weight="bold" />}>
            Add stop
          </Button>
          <Button variant="quiet">Not now</Button>
          <Button variant="danger" size="sm">
            Delete trip
          </Button>
          <Button size="sm" busy>
            Saving
          </Button>
          <Button disabled>Publish</Button>
          <IconButton label="Save">
            <BookmarkSimpleIcon />
          </IconButton>
          <Menu
            trigger={
              <IconButton label="More">
                <DotsThreeIcon weight="bold" />
              </IconButton>
            }
          >
            <MenuItem icon={<CopyIcon />}>Duplicate</MenuItem>
            <MenuItem icon={<BedIcon />}>Move to day 3</MenuItem>
            <MenuRule />
            <MenuItem danger icon={<TrashIcon />}>
              Delete stop
            </MenuItem>
          </Menu>
          <Popover trigger={<Button variant="soft">Popover</Button>} label="Example">
            Popovers hold one short form or explanation.
          </Popover>
          <Button variant="soft" onClick={() => setOpen(true)}>
            Dialog
          </Button>
          <Button
            variant="soft"
            onClick={() =>
              toast({
                message: 'Removed “Coffee tasting”',
                action: { label: 'Undo', run: () => toast('Put back') },
              })
            }
          >
            Toast
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-paper shadow-card p-5">
          <Segmented
            label="Side panel"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'map', label: 'Map' },
              { value: 'budget', label: 'Budget' },
              { value: 'assistant', label: 'Assistant' },
            ]}
          />
          <Tag>Estimate</Tag>
          <Tag tone="signal">Live fare, 4 min ago</Tag>
          <Tag tone="ok">Paid</Tag>
          <Tag tone="warn" icon={<WarningIcon weight="fill" />}>
            Closes soon
          </Tag>
          <Tag tone="stop">Closed at arrival</Tag>
          <Tag tone="day">Day 1</Tag>
        </div>
      </Block>

      <Block title="A day">
        <DayExample />
      </Block>

      <Block title="Budget">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <MoneyStrip
            paid={3_450_000}
            later={1_800_000}
            open={1_700_000}
            budget={8_500_000}
            people={2}
            className="self-start"
          />
          <MoneyPanel
            paid={3_450_000}
            later={1_800_000}
            open={1_700_000}
            budget={8_500_000}
            people={2}
          />
          <MoneyPanel
            paid={3_450_000}
            later={1_800_000}
            open={4_150_000}
            budget={8_500_000}
            people={2}
          />
        </div>
      </Block>

      <Block title="Fields">
        <div className="grid gap-6 rounded-xl bg-paper shadow-card p-6 md:grid-cols-2">
          <Field label="Price" hint="Rp 2.500.000 total for 2 people (2 × Rp 1.250.000)">
            {(p) => <Input {...p} defaultValue="1,25jt/org" />}
          </Field>
          <Field label="Price" error="Did you mean Rp 850.000? Confirm the amount first.">
            {(p) => <Input {...p} defaultValue="850" />}
          </Field>
          <Field label="Getting around">
            {(p) => (
              <Select {...p}>
                <option>Best for each leg</option>
                <option>Car or taxi</option>
              </Select>
            )}
          </Field>
          <Field label="Anything to change?" optional>
            {(p) => <Textarea {...p} placeholder="Fewer temples, more beach" />}
          </Field>
          <Stepper label="Adults" value={adults} min={1} max={9} onChange={setAdults} />
          <div>
            <Switch
              label="Show the cost"
              hint="Per person, by category"
              checked={on}
              onChange={setOn}
            />
            <Checkbox label="Only what still needs booking" checked={on} onChange={setOn} />
          </div>
          <div className="flex flex-col gap-1.5 md:col-span-2">
            {(['Paid', 'Booked, pay later'] as const).map((label, i) => (
              <ChoiceCard
                key={label}
                name="kit-choice"
                checked={on === !i}
                onChange={() => setOn(!i)}
              >
                <span className="font-medium">{label}</span>
              </ChoiceCard>
            ))}
          </div>
        </div>
      </Block>

      <Block title="States">
        <div className="grid gap-4 lg:grid-cols-2">
          <Notice title="Live transit is not available here">
            Google has no train times for Tokyo in Snaptrip. Enter your own travel time or open the
            route in Google Maps.
          </Notice>
          <Notice
            tone="warn"
            title="Only 6 min to spare before “Lunch in Ubud”"
            action={<Button size="sm">Move 2 stops later</Button>}
          />
          <LoadFailed what="Trips" onRetry={() => undefined} />
          <div className="flex flex-col gap-2 rounded-xl bg-paper shadow-card p-5">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
        <EmptyState
          title="No trips yet"
          action={<Button>Plan a trip</Button>}
          art={<Koper mood="asking" className="size-16" />}
        >
          Describe a trip and the days, rides and budget appear here.
        </EmptyState>
      </Block>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Shorten the trip?"
        description="Day 4 goes away. Its 3 stops move to Unscheduled."
        footer={
          <>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              Keep 4 days
            </Button>
            <Button onClick={() => setOpen(false)}>Shorten to 3 days</Button>
          </>
        }
      >
        <p>Nothing is deleted. Booked stops keep their real dates.</p>
      </Dialog>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="display mb-3 text-xl">{title}</h2>
      {children}
    </section>
  );
}

function DayExample() {
  const stops = [
    {
      time: '08:30 to 10:30',
      label: 'Tirta Empul holy spring',
      note: 'Bring a change of clothes',
      cost: 100_000,
    },
    {
      time: '11:00 to 12:30',
      label: 'Tegallalang rice terraces',
      note: 'Open until 18:00',
      cost: 50_000,
    },
    { time: '13:00 to 14:00', label: 'Lunch at a warung in Ubud', note: '', cost: 220_000 },
  ];
  const rides = [
    { object: 'car', text: '18 min by car', more: '6,2 km, 12 min to spare' },
    { object: 'scooter', text: '14 min by scooter', more: '7,9 km, 16 min to spare' },
  ] as const;
  return (
    <div className="day-2 max-w-lg">
      <DayHeader
        number={2}
        title="Saturday in Ubud"
        subtitle="Day 2, 13 February"
        object="gate"
        facts={[
          { label: 'stops', value: 3 },
          { label: 'on the road', value: '1 h 5 min' },
          { label: 'for two', value: formatIdr(370_000) },
        ]}
        actions={
          <Button variant="day" size="sm" icon={<PlusIcon weight="bold" />}>
            Add stop
          </Button>
        }
      />
      <ol className="mt-2 rounded-xl bg-paper p-1 shadow-card">
        {stops.map((s, i) => (
          <li key={s.label}>
            <StopRow
              number={i + 1}
              object={objectFor(s.label)}
              time={s.time}
              title={s.label}
              note={s.note}
              end={<span className="font-semibold">{formatIdr(s.cost)}</span>}
            />
            {rides[i] && (
              <RideRow object={rides[i].object}>
                <span className="font-semibold">{rides[i].text}</span>
                <span className="text-sm text-slate">{rides[i].more}</span>
              </RideRow>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
