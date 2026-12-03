import {useMemo} from 'react'
import type {Bet} from './App'

const categoryOrder = ['COMBOS', 'GOALS', 'ASSISTS', 'MONEYLINE', 'SPREAD', 'OTHER']

export function wagerCategoryKey(bet: Bet) {
 return bet.category?.trim().toUpperCase() || 'COMBOS'
}

function categoryLabel(category: string) {
 return category.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase())
}
const units = new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', signDisplay: 'exceptZero'})

const signedUnits = new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'})

type Props = {
 bets: Bet[]
 date: string
 netOf: (bet: Bet) => number
 activeCategory: string | null
 onCategoryChange: (category: string | null) => void
}

export function DailyUnitsSummary({bets, date, netOf, activeCategory, onCategoryChange}: Props) {
 const dayBets = useMemo(() => bets.filter(bet => bet.date === date), [bets, date])
 const cards = useMemo(() => {
  const empty = () => ({stake: 0, dollars: 0, netUnits: 0})
  const slate = empty()
  const categories = new Map<string, ReturnType<typeof empty>>()
  for (const bet of dayBets) {
   if (bet.status === 'VOID' || !Number.isFinite(bet.units)) continue
   const category = wagerCategoryKey(bet)
   const bucket = categories.get(category) ?? empty()
   categories.set(category, bucket)
   const settled = bet.status === 'WON' || bet.status === 'LOST'
   const net = settled ? netOf(bet) : 0
   for (const total of [slate, bucket]) {
    total.stake += bet.units
    total.dollars += net
    total.netUnits += bet.unitSize > 0 ? net / bet.unitSize : 0
   }
  }
  const rank = (category: string) => {
   const index = categoryOrder.indexOf(category)
   return index < 0 ? categoryOrder.length : index
  }
  const ordered = [...categories].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
  return [
   {key: 'slate', label: 'Total Units Bet', category: null, isTotal: true, ...slate},
   ...ordered.map(([category, totals]) => ({
    key: 'category:' + category, label: categoryLabel(category), category, isTotal: false, ...totals
   }))
  ]
 }, [dayBets, netOf])

 return <div className="dailyUnitsSummary" role="group" aria-label={'Slate wager breakdown for ' + date}>
  {cards.map(({key, label, category, isTotal, stake, dollars, netUnits}) => {
   const tone = dollars >= 0.005 ? 'positive' : dollars <= -0.005 ? 'negative' : 'neutral'
   return <button type="button" key={key} aria-pressed={activeCategory === category}
    onClick={() => onCategoryChange(category)} className={isTotal ? 'dailyUnitsCard isTotal' : 'dailyUnitsCard'} data-pnl={tone}>
    <span className="dailyUnitsLabel">
     <span>{label}</span>
     <span className="dailyUnitsStake">{units.format(stake)}u</span>
    </span>
    <span className="dailyUnitsProfit" aria-label="Settled P/L">
     <span className="dailyUnitsCash">{money.format(dollars)}</span>
     <span className="dailyUnitsNet">({signedUnits.format(netUnits)}u)</span>
    </span>
   </button>
  })}
 </div>
}
