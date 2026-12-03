import {useMemo} from 'react'
import type {Bet} from './App'

const labels = ['Combos', 'Goals', 'Assists', 'Other'] as const
const units = new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', signDisplay: 'exceptZero'})

const signedUnits = new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'})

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

 return <div className="dailyUnitsSummary" role="group" aria-label={'Slate wager breakdown for ' + date}>
  {(['Total', ...labels] as const).filter(label => label === 'Total' || sums[label].count > 0).map(label => {
   const {stake, dollars, netUnits} = sums[label]
   const tone = dollars >= 0.005 ? 'positive' : dollars <= -0.005 ? 'negative' : 'neutral'
   return <div key={label} className={label === 'Total' ? 'dailyUnitsCard isTotal' : 'dailyUnitsCard'} data-pnl={tone}>
    <div className="dailyUnitsLabel">
     <span>{label === 'Total' ? 'Total Units Bet' : label}</span>
     <span className="dailyUnitsStake">{units.format(stake)}u</span>
    </div>
    <div className="dailyUnitsProfit" aria-label="Settled P/L">
     <span className="dailyUnitsCash">{money.format(dollars)}</span>
     <span className="dailyUnitsNet">({signedUnits.format(netUnits)}u)</span>
    </div>
   </div>
  })}
 </div>
}
