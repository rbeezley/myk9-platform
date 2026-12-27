# entry-payment-golden-path Specification

## Purpose

Entry start, dog selection, payment and confirmation flows share
the existing registration wizard, cart, checkout, Show Desk, and confirmation
surfaces. Role-specific entry paths route users into the right mode without
duplicating the underlying workflow.

## Requirements

### Requirement: Canonical entry start routes

The system SHALL route entry-start actions through the existing registration wizard, cart, Show Desk, and confirmation surfaces instead of introducing a duplicate entry or payment workflow.

#### Scenario: Exhibitor starts self-entry

- **WHEN** an exhibitor chooses to enter a show for their own dogs
- **THEN** the system SHALL route them to `/shows/:showId/register`
- **AND** the system SHALL use the exhibitor self-service workflow mode

#### Scenario: Secretary starts on-behalf entry

- **WHEN** a secretary chooses to add entries for another exhibitor, a paper entry, or a mail-in entry
- **THEN** the system SHALL route them to `/secretary/register/:showId`
- **AND** the system SHALL use a secretary workflow mode with on-behalf controls

#### Scenario: Secretary adds a late or day-of entry

- **WHEN** a secretary adds an entry after entries close or on show day
- **THEN** the system SHALL use the same `/secretary/register/:showId` workflow, with no separate late-entry action or mode
- **AND** an old link carrying `entryMode=late` SHALL open that same workflow

#### Scenario: Secretary adds an entry with no internet

- **WHEN** a secretary saves an entry while myK9Show cannot be reached
- **THEN** the system SHALL save it on the device and upload it later, without asking the secretary to choose a mode
- **AND** the system SHALL not offer a card payment, and SHALL say why

#### Scenario: Secretary selects a full class

- **WHEN** a secretary selects a class that is full
- **THEN** the system SHALL let them choose, for that dog and class, the waitlist or entering the dog over the limit
- **AND** with no internet, or where the class takes no waitlist, the system SHALL say that selecting it enters the dog over the limit

### Requirement: Secretary add-entries decision point

The system SHALL provide one secretary-facing add-entries decision point that asks whose dog is being entered and then links to the canonical workflow for that answer.

#### Scenario: Secretary chooses own dogs

- **WHEN** a secretary chooses to enter their own dogs from the add-entries decision point
- **THEN** the system SHALL link to the exhibitor self-service route for the current show
- **AND** the system SHALL not duplicate dog, class, handler, or payment collection in the decision point

#### Scenario: Secretary chooses another exhibitor

- **WHEN** a secretary chooses to enter another exhibitor's dog from the add-entries decision point
- **THEN** the system SHALL link to the secretary registration route for the current show
- **AND** the system SHALL not duplicate dog, class, handler, or payment collection in the decision point

### Requirement: Audience-scoped dog selection

The system SHALL scope dog selection tools by workflow audience so exhibitors do not see secretary-grade all-dog tools and secretaries retain the tools needed to record on-behalf entries.

#### Scenario: Exhibitor self-service dog scope

- **WHEN** the registration wizard is in exhibitor self-service mode
- **THEN** the system SHALL only use dogs owned by the logged-in exhibitor
- **AND** the system SHALL not show all-dog search, bulk selection, or create-new exhibitor controls

#### Scenario: Secretary dog scope

- **WHEN** the registration wizard is in secretary or admin mode
- **THEN** the system SHALL show dog selection with advanced all-dog search
- **AND** the system SHALL allow permitted bulk selection and create-new tools

#### Scenario: Multiple-owner selection guard

- **WHEN** selected dogs resolve to multiple owners or to no owner
- **THEN** the system MUST block continuation to payment
- **AND** the system SHALL explain the issue in plain language

### Requirement: Payment rail boundaries

The system SHALL offer payment methods that match the active workflow and shall guard submission against invalid payment rails.

#### Scenario: Exhibitor card checkout

- **WHEN** an exhibitor self-service entry has fees due and online card checkout is available
- **THEN** the system SHALL default or guide the exhibitor to secure Stripe-hosted card checkout
- **AND** the system SHALL not collect card details inside myK9Show

#### Scenario: Secretary on-behalf payment methods

- **WHEN** the wizard is in secretary or admin mode
- **THEN** the system SHALL not render card checkout as a selectable payment method
- **AND** the system SHALL allow only configured on-behalf methods such as check, cash, waived, or already-received payment

#### Scenario: Crafted on-behalf card attempt

- **WHEN** a loaded draft, crafted URL, or stale state attempts to submit a secretary/admin entry with card checkout
- **THEN** the system MUST reject the submission before checkout handoff
- **AND** the system SHALL tell the user that online card checkout is only for exhibitors paying for their own entries

#### Scenario: Payment method persistence

- **WHEN** a secretary submits a check, cash, waived, or already-received entry
- **THEN** the system MUST submit the selected payment method with the entry payload
- **AND** the system MUST not silently store the entry as an online card payment

### Requirement: Confirmation and next-step clarity

The system SHALL show confirmation copy and next steps that match the submitted payment and entry state.

#### Scenario: Paid online confirmation

- **WHEN** an exhibitor returns from successful online checkout
- **THEN** the system SHALL confirm that payment was recorded
- **AND** the system SHALL show known confirmation numbers, entry summaries, and armband information when available

#### Scenario: Pay-at-show confirmation

- **WHEN** an entry is submitted with check or cash due at the show
- **THEN** the system SHALL say the entry was submitted and payment is due at the show
- **AND** the system SHALL not imply the entry was paid online

#### Scenario: Waived or already-received confirmation

- **WHEN** a secretary submits a waived or already-received payment entry
- **THEN** the system SHALL confirm the entry submission and recorded payment state
- **AND** the system SHALL preserve any payment reference or notes captured during submission

#### Scenario: Missing armband assignment

- **WHEN** an entry is submitted but armband assignment is unavailable or fails
- **THEN** the system SHALL tell the secretary that the entry was submitted
- **AND** the system SHALL clearly direct them to assign the armband from the existing Entries Management surface

### Requirement: Staff entry return path

The system SHALL return staff to Entry Forms, the home of the show's entries.

#### Scenario: Staff entry completes

- **WHEN** a secretary completes an entry
- **THEN** the system SHALL return them to `/shows/:showId/entries`
- **AND** the system SHALL not send them to the public show details page

#### Scenario: Staff entry is cancelled

- **WHEN** a secretary cancels or backs out of an entry
- **THEN** the system SHALL return them to the page they started from

### Requirement: Offline-aware show-day behavior

The system SHALL keep show-day entry operations aligned with existing offline-first and sync expectations.

#### Scenario: Show-day on-behalf entry with unreliable network

- **WHEN** a secretary records a pay-at-show or already-received entry during show-day operations
- **THEN** the system SHALL use established registration and entry submission paths that participate in existing sync behavior
- **AND** the system SHALL not require Stripe checkout for that entry

#### Scenario: Online checkout unavailable

- **WHEN** card checkout cannot be started because the user is offline or Stripe checkout is unavailable
- **THEN** the system SHALL present a calm retry or alternate-payment path appropriate to the active workflow
- **AND** the system SHALL not present the condition as a show-day blocking failure for secretary pay-at-show entry
