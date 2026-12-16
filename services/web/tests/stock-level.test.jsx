import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import StockLevel from '../src/components/StockLevel'

it('shows available pieces without inventing a total or disclosing reservations', () => {
  const model = { name: '验收设备', available: 3, displayCapacity: 10 }
  const { container, rerender } = render(<StockLevel model={model} />)
  expect(screen.getByText('3')).toBeVisible()
  expect(screen.getByLabelText('验收设备：3 件可借')).toBeInTheDocument()
  expect(container.querySelectorAll('.stock-meter__unit')).toHaveLength(3)
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  rerender(<StockLevel model={{ ...model, available: 1 }} />)
  expect(screen.getByLabelText('验收设备：1 件可借')).toBeInTheDocument()
  expect(container.querySelectorAll('.stock-meter__unit')).toHaveLength(1)
  rerender(<StockLevel model={{ ...model, available: 0 }} />)
  expect(screen.getByLabelText('验收设备：暂无可借设备')).toBeInTheDocument()
  expect(container.querySelectorAll('.stock-meter__unit')).toHaveLength(0)
})
