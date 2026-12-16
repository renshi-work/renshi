import { useState } from 'react'
import { CalendarIcon, ChevronDownIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Calendar } from '@renshi/design/components/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Select, SelectContent, SelectGroup, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { useNow } from '@/hooks/use-now'
import { dayWords, HOURLY_STEPS, type RoutineSchedule } from '../shared'
import { hoursLabel, KIND_LABELS, monthDayLabel, onceDay, scheduleTime, WEEK, withDay, withKind, withTime, type ScheduleKind } from './schedule-form'
import { TimeField } from './TimeField'

type Of<K extends ScheduleKind> = Extract<RoutineSchedule, { kind: K }>
type Change = (schedule: RoutineSchedule) => void

/** When it runs: how often, what that asks for (a date, days, hours), and the time of day. */
export function RoutineWhen({ schedule, onChange }: { schedule: RoutineSchedule; onChange: Change }) {
  const time = scheduleTime(schedule)
  return (
    <>
      <Select value={schedule.kind} onValueChange={(kind) => onChange(withKind(schedule, kind as ScheduleKind, Date.now()))}>
        <SelectTrigger size="sm" className="w-30" aria-label="How often">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          <SelectGroup>
            {(Object.keys(KIND_LABELS) as ScheduleKind[]).map((kind) => (
              <SelectItem key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {schedule.kind === 'once' && <OnceDay schedule={schedule} onChange={onChange} />}
      {schedule.kind === 'hourly' && <Hours schedule={schedule} onChange={onChange} />}
      {schedule.kind === 'weekly' && <WeekDays schedule={schedule} onChange={onChange} />}
      {schedule.kind === 'monthly' && <MonthDay schedule={schedule} onChange={onChange} />}
      {time !== undefined && <TimeField value={time} onChange={(next) => onChange(withTime(schedule, next, Date.now()))} />}
    </>
  )
}

function OnceDay({ schedule, onChange }: { schedule: Of<'once'>; onChange: Change }) {
  const now = useNow()
  const [open, setOpen] = useState(false)
  const day = onceDay(schedule)
  // A date that passed is not a month to open on.
  const month = day && day.getTime() > now ? day : new Date(now)
  const words = day ? dayWords(day.getTime(), now) : 'Choose a day'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="w-42 justify-start font-normal" aria-label={`Day: ${words}`}>
          <CalendarIcon data-icon="inline-start" className="text-muted-foreground" />
          <span className="flex-1 text-left first-letter:uppercase">{words}</span>
          <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0" aria-label="Day">
        <Calendar
          mode="single"
          required
          autoFocus
          weekStartsOn={1}
          disabled={{ before: new Date(now) }}
          defaultMonth={month}
          selected={day}
          onSelect={(next) => {
            setOpen(false)
            onChange(withDay(schedule, next, Date.now()))
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function Hours({ schedule, onChange }: { schedule: Of<'hourly'>; onChange: Change }) {
  return (
    <Select value={String(schedule.every)} onValueChange={(every) => onChange({ ...schedule, every: HOURLY_STEPS.find((n) => String(n) === every) ?? schedule.every })}>
      <SelectTrigger size="sm" className="w-30" aria-label="Every">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        <SelectGroup>
          {HOURLY_STEPS.map((every) => (
            <SelectItem key={every} value={String(every)}>
              {hoursLabel(every)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function WeekDays({ schedule, onChange }: { schedule: Of<'weekly'>; onChange: Change }) {
  return (
    <ToggleGroup
      type="multiple"
      size="sm"
      spacing={1}
      aria-label="Days"
      value={schedule.days.map(String)}
      // At least one stays: without a day it would never run.
      onValueChange={(days) => days.length && onChange({ ...schedule, days: days.map(Number).sort((a, b) => a - b) })}
    >
      {WEEK.map((day, i) => (
        <ToggleGroupItem
          key={day}
          value={String(i + 1)}
          aria-label={day}
          title={day}
          className="w-7 border px-0 text-muted-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
        >
          {day[0]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

function MonthDay({ schedule, onChange }: { schedule: Of<'monthly'>; onChange: Change }) {
  return (
    <Select value={String(schedule.day)} onValueChange={(day) => onChange({ ...schedule, day: day === 'last' ? day : Number(day) })}>
      <SelectTrigger size="sm" className="w-32" aria-label="Day of the month">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="max-h-72">
        <SelectGroup>
          {MONTH_DAYS.map((day) => (
            <SelectItem key={day} value={String(day)}>
              {monthDayLabel(day)}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectItem value="last">{monthDayLabel('last')}</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
