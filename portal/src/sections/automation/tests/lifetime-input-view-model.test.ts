import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LifetimeInputViewModel } from '../lifetime-input-view-model.js'

const TicketMin = 5 * 60 * 1000
const TicketMax = 7 * 24 * 60 * 60 * 1000

describe('LifetimeInputViewModel', () =>
{
    it('computes milliseconds from the value and unit', () =>
    {
        const ticket = new LifetimeInputViewModel(TicketMin, TicketMax)
        ticket.Value = 24
        ticket.Unit = LifetimeInputViewModel.Hours
        assert.equal(ticket.Ms, 24 * 60 * 60 * 1000)
        assert.equal(ticket.IsValid, true)
    })

    it('is invalid above the range', () =>
    {
        const ticket = new LifetimeInputViewModel(TicketMin, TicketMax)
        ticket.Value = 8
        ticket.Unit = LifetimeInputViewModel.Days
        assert.equal(ticket.IsValid, false)
    })

    it('is invalid below the range', () =>
    {
        const ticket = new LifetimeInputViewModel(TicketMin, TicketMax)
        ticket.Value = 1
        ticket.Unit = LifetimeInputViewModel.Minutes
        assert.equal(ticket.IsValid, false)
    })

    it('is invalid for a non-positive or non-integer value', () =>
    {
        const ticket = new LifetimeInputViewModel(TicketMin, TicketMax)
        ticket.Unit = LifetimeInputViewModel.Hours
        ticket.Value = 0
        assert.equal(ticket.IsValid, false)
        ticket.Value = 1.5
        assert.equal(ticket.IsValid, false)
    })

    it('loads from milliseconds, choosing a whole unit', () =>
    {
        const ticket = LifetimeInputViewModel.FromMs(TicketMin, TicketMax, 24 * 60 * 60 * 1000)
        assert.equal(ticket.Ms, 24 * 60 * 60 * 1000)
        assert.equal(ticket.IsValid, true)
    })
})
