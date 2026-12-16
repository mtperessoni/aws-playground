import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/ui/__tests__/helpers'
import { dotSlot, EdgeParticlesView, EdgePulse, particleOutcomes } from './edges'

const PATH = 'M0,0 C50,0 50,100 100,100'

describe('REQ-004.11 request dots on an edge', () => {
  it('spreads the failing dots over the stream instead of bunching them', () => {
    expect(particleOutcomes({ count: 4, durS: 1.6, failShare: 0.5, blockedShare: 0 })).toEqual([
      'ok',
      'fail',
      'ok',
      'fail',
    ])
    expect(particleOutcomes({ count: 6, durS: 1.6, failShare: 0, blockedShare: 0 })).toEqual(
      Array(6).fill('ok'),
    )
    expect(
      particleOutcomes({ count: 3, durS: 1.6, failShare: 0.25, blockedShare: 1 }).every(
        (o) => o === 'blocked',
      ),
    ).toBe(true)
  })

  it('draws one moving dot per slot, phased along the trip, hidden from assistive tech', () => {
    render(
      <svg aria-hidden>
        <EdgeParticlesView
          path={PATH}
          particles={{ count: 4, durS: 2, failShare: 0.25, blockedShare: 0 }}
        />
      </svg>,
    )
    const group = screen.getByTestId('edge-particles')
    expect(group).toHaveAttribute('aria-hidden', 'true')
    expect(group).toHaveClass('canvas-particles')
    const dots = screen.getAllByTestId('edge-particle')
    expect(dots).toHaveLength(4)
    expect(dots.filter((d) => d.dataset.outcome === 'fail')).toHaveLength(1)
    // Four dots over six fixed slots: slots 0, 2, 3, 5 of a 2 s trip.
    const begins = dots.map((d) => d.querySelector('animateMotion')?.getAttribute('begin'))
    expect(begins).toEqual(['0.00s', '0.67s', '1.00s', '1.67s'])
    for (const d of dots) {
      const motion = d.querySelector('animateMotion')
      expect(motion).toHaveAttribute('path', PATH)
      expect(motion).toHaveAttribute('dur', '2s')
      expect(motion).toHaveAttribute('repeatCount', 'indefinite')
    }
    // A failing dot travels as a normal one and turns red only on arrival.
    const fail = dots.find((d) => d.dataset.outcome === 'fail')
    const burst = fail?.querySelector('.canvas-particle-burst animate[attributeName="opacity"]')
    expect(burst).toHaveAttribute('values', '0;0;1;0')
    expect(burst?.getAttribute('keyTimes')?.split(';').map(Number)).toEqual([0, 0.85, 0.87, 1])
    // Every dot stays hidden until its own animation applies (no flash at the canvas origin).
    for (const d of dots) {
      expect(d).toHaveAttribute('visibility', 'hidden')
      expect(d.querySelector('set')).toHaveAttribute('to', 'visible')
    }
  })

  it('keeps the dots that keep their slot when the count changes', () => {
    expect([0, 1, 2].map((i) => dotSlot(i, 3))).toEqual([0, 2, 4])
    expect([0, 1, 2, 3, 4, 5].map((i) => dotSlot(i, 6))).toEqual([0, 1, 2, 3, 4, 5])
    expect(dotSlot(0, 1)).toBe(0)
  })

  it('stops a blocked dot halfway', () => {
    render(
      <svg aria-hidden>
        <EdgeParticlesView
          path={PATH}
          particles={{ count: 1, durS: 1.6, failShare: 0, blockedShare: 1 }}
        />
      </svg>,
    )
    const motion = screen.getByTestId('edge-particle').querySelector('animateMotion')
    expect(motion).toHaveAttribute('keyPoints', '0;0.5;0.5')
  })

  it('the path walk dot crosses the edge once', () => {
    render(
      <svg aria-hidden>
        <EdgePulse path={PATH} />
      </svg>,
    )
    const motion = screen.getByTestId('edge-pulse').querySelector('animateMotion')
    expect(motion).toHaveAttribute('begin', 'indefinite')
    expect(motion).toHaveAttribute('fill', 'freeze')
    expect(motion).not.toHaveAttribute('repeatCount')
  })
})
