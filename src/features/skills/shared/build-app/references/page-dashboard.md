# A page for watching: a few numbers, a trend, what needs someone

For someone who opens it every morning to know whether something needs them. Not for showing all the data there is.

- Start from the question ("are we late?"), and give each number the two things that make it readable: what it was before, and whether that is good. A number nobody would act on is left out. Four at most.
- The worst first: late before open, open before the average.
- Every number leads to the list it counts (the arrow), and that list is already filtered. Both count the same way.
- One chart that answers "is it getting better?": a line over time; bars to compare a few things; a table for exact values. No pie, no gauge, no second axis. The series are named, in the legend or on the line.
- Then the short list of what to do now, five to eight rows, with a link to the rest. An action is on the rows that need one, not on "Passed".
- In the narrow pane the figures stay two or three to a row: one per row fills the first screen before anything says what to look into. Wide, two blocks side by side have about the same height; otherwise one goes under the other.
- The period is in the path. Say when the data is from if it is not live.

```tsx
// overview.tsx
import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, AppToolbar, Button, Card, CardAction, CardContent, CardDescription, CardHeader, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, cn, Item as Row, ItemContent, ItemDescription, ItemGroup, ItemTitle, Skeleton, ToggleGroup, ToggleGroupItem, ViewLayout, ViewLayoutContent, ViewLayoutMain, ViewLayoutSection, type ChartConfig } from '@renshi/ui'
import { setTitle, useQuery } from '@renshi/app'
import { format } from 'date-fns'
import { ArrowRightIcon } from 'lucide-react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { loadOverview } from './data'
import { useParam } from './params'

const config = { opened: { label: 'Opened', color: 'var(--chart-1)' }, closed: { label: 'Closed', color: 'var(--chart-2)' } } satisfies ChartConfig
const day = (at: string) => format(new Date(at), 'd MMM')

export function Overview() {
  const navigate = useNavigate()
  const [days, setDays] = useParam('days', '30')
  const { data, error, reload } = useQuery(() => loadOverview(Number(days)), [days], { key: 'overview' })
  useEffect(() => setTitle('Overview'), [])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <ToggleGroup type="single" size="sm" aria-label="Period" value={days} onValueChange={(v) => v && setDays(v)}>
          {['7', '30', '90'].map((d) => <ToggleGroupItem key={d} value={d}>{d} days</ToggleGroupItem>)}
        </ToggleGroup>
      </AppToolbar>
      <ViewLayout className="min-h-0 flex-1">
        <ViewLayoutMain>
          <ViewLayoutContent>
            {error && !data ? (
              <Alert variant="destructive">
                <AlertTitle>Could not load the overview</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
                <AlertAction><Button size="sm" variant="outline" onClick={reload}>Try again</Button></AlertAction>
              </Alert>
            ) : !data ? (
              <Skeleton className="h-80 w-full" />
            ) : (
              <div className="@container flex flex-col gap-6">
                <div className="grid grid-cols-2 gap-4 @sm:grid-cols-3">
                  <Figure label="Late" value={data.late} before={data.lateBefore} good="down" to="/requests?view=unread" />
                  <Figure label="Open" value={data.open} before={data.openBefore} good="down" to="/requests" />
                  <Figure label="First answer" value={data.answer} before={data.answerBefore} good="down" unit="h" />
                </div>
                <div className="grid gap-6 @4xl:grid-cols-[3fr_2fr]">
                  <ViewLayoutSection title="Opened and closed, per day">
                    <ChartContainer config={config} className="h-64 w-full">
                      <LineChart data={data.perDay} accessibilityLayer>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey="day" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={32} />
                        <YAxis width={28} tickLine={false} axisLine={false} allowDecimals={false} />
                        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => day(p[0]?.payload.day)} />} />
                        <ChartLegend content={<ChartLegendContent />} />
                        <Line dataKey="opened" stroke="var(--color-opened)" strokeWidth={2} dot={false} isAnimationActive={false} />
                        <Line dataKey="closed" stroke="var(--color-closed)" strokeWidth={2} dot={false} isAnimationActive={false} />
                      </LineChart>
                    </ChartContainer>
                  </ViewLayoutSection>
                  <ViewLayoutSection title="Waiting longest" action={<Button size="xs" variant="link" asChild><Link to="/requests">All</Link></Button>}>
                    <ItemGroup className="gap-2">
                      {data.waiting.map((r) => (
                        <Row key={r.id} size="sm" variant="outline" asChild>
                          <button type="button" className="text-left" onClick={() => navigate('/requests/' + r.id)}>
                            <ItemContent>
                              <ItemTitle>{r.title || 'No title'}</ItemTitle>
                              <ItemDescription>{r.from}</ItemDescription>
                            </ItemContent>
                          </button>
                        </Row>
                      ))}
                    </ItemGroup>
                  </ViewLayoutSection>
                </div>
              </div>
            )}
          </ViewLayoutContent>
        </ViewLayoutMain>
      </ViewLayout>
    </div>
  )
}

/** A number, how it moved since the period before, and the list it counts. */
function Figure({ label, value, before, good, unit = '', to }: { label: string; value: number; before: number; good: 'up' | 'down'; unit?: string; to?: string }) {
  const change = Math.round((value - before) * 10) / 10
  const better = good === 'up' ? change > 0 : change < 0
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        {to && <CardAction><Button size="icon-xs" variant="ghost" aria-label={'Show: ' + label} asChild><Link to={to}><ArrowRightIcon /></Link></Button></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {/* Not a CardTitle: its size in a small card wins over text-2xl. */}
        <span className="text-2xl font-semibold tabular-nums">{value}{unit && ' ' + unit}</span>
        <span className={cn('text-xs tabular-nums', !change ? 'text-muted-foreground' : better ? 'text-success' : 'text-destructive')}>
          {change ? (change > 0 ? '+' : '−') + Math.abs(change) + (unit && ' ' + unit) : 'No change'} <span className="text-muted-foreground">vs the period before</span>
        </span>
      </CardContent>
    </Card>
  )
}
```
