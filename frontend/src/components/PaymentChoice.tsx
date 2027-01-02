import type { PaymentMethod } from '../lib/types'

const OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'test_approve', label: 'Approve the payment' },
  { value: 'test_decline', label: 'Decline the payment' },
]

/** Stands in for a real payment form until a provider is connected. */
export function PaymentChoice({ value, onChange }: { value: PaymentMethod; onChange: (method: PaymentMethod) => void }) {
  return (
    <div className="payment" role="radiogroup" aria-label="Test payment">
      <p><strong>Test payment.</strong> No money is taken.</p>
      {OPTIONS.map((option) => (
        <label key={option.value}>
          <input type="radio" name="method" checked={value === option.value} onChange={() => onChange(option.value)} />
          {option.label}
        </label>
      ))}
    </div>
  )
}
