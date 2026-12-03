import {useMemo} from 'react'
import type {Bet} from './App'

const labels = ['Combos', 'Goals', 'Assists', 'Other'] as const
const units = new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', signDisplay: 'exceptZero'})

function profit(dollars: number, netUnits: number) {
 return money.format(dollars) + ' (' + (netUnits > 0 ? '+' : '') + units.format(netUnits) + 'u)'
}

type Props = {
 bets: Bet[]
 date: string
 netOf: (bet: Bet) => number
}

export function DailyUnitsSummary({bets, date, netOf}: Props) {
 const dayBets = useMemo(() => bets.filter(bet => bet.date === date), [bets, date])
 const sums = useMemo(() => {
  const empty = () => ({stake: 0, dollars: 0, netUnits: 0, count: 0})
  const totals = {Total: empty(), Combos: empty(), Goals: empty(), Assists: empty(), Other: empty()}
  for (const bet of dayBets) {
   if (bet.status === 'VOID' || !Number.isFinite(bet.units)) continue
   const category = (bet.category || 'COMBOS').trim().toUpperCase()
   const bucket = category === 'COMBOS' ? 'Combos' : category === 'GOALS' ? 'Goals' : category === 'ASSISTS' ? 'Assists' : 'Other'
   const settled = bet.status === 'WON' || bet.status === 'LOST'
   const net = settled ? netOf(bet) : 0
   for (const total of [totals.Total, totals[bucket]]) {
    total.count++
    total.stake += bet.units
    total.dollars += net
    total.netUnits += bet.unitSize > 0 ? net / bet.unitSize : 0
   }
  }
  return totals
 }, [dayBets, netOf])

 return <div role="group" aria-label={'Slate wager breakdown for ' + date}
  style={{display: 'flex', flexWrap: 'wrap', gap: '8px 18px', flex: '1 1 auto', minWidth: 0}}>
  {(['Total', ...labels] as const).filter(label => label === 'Total' || sums[label].count > 0).map(label => {
   const {stake, dollars, netUnits} = sums[label]
   return <div key={label} style={{display: 'grid', gap: 3, whiteSpace: 'nowrap'}}>
    <strong>{label === 'Total' ? 'Total Units Bet' : label}: {units.format(stake)}u</strong>
    <span>Settled P/L: <b className={dollars > 0 ? 'good' : dollars < 0 ? 'bad' : ''}>{profit(dollars, netUnits)}</b></span>
   </div>
  })}
 </div>
}
