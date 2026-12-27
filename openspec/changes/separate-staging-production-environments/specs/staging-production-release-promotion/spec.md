## ADDED Requirements

### Requirement: Development and production are isolated

The development site MUST use its own Supabase project, Stripe test mode and no real email or SMS delivery, and MUST NOT read or write the production database.

#### Scenario: A change is tried on the development site

- **WHEN** a migration and front-end change are deployed to development and exercised
- **THEN** the production database and deployment are unchanged

### Requirement: The development site is private

The system SHALL require sign-in for `dev.myk9show.com` and SHALL send `noindex`.

#### Scenario: A signed-out visitor opens the development site

- **WHEN** a visitor without access requests it
- **THEN** no application or data is served

### Requirement: Production releases a tested commit

The system SHALL refuse a production release of a commit that has no successful development deployment.

#### Scenario: Commit was never on development

- **WHEN** a production release is requested for it
- **THEN** the release fails before anything is published

### Requirement: No weekend production releases without approval

The system SHALL refuse production front-end, migration and Edge Function releases from Friday 18:00 to Monday 06:00 America/Chicago unless the owner's typed approval is supplied, and SHALL record that approval.

#### Scenario: Saturday release without approval

- **WHEN** a production release is started on Saturday without approval
- **THEN** it is refused

#### Scenario: Saturday emergency with approval

- **WHEN** the owner types an approval for lost data, payments or scoring
- **THEN** the release proceeds and the approval is recorded

#### Scenario: Development during the weekend

- **WHEN** a development deployment is started on Saturday
- **THEN** it proceeds

### Requirement: Refresh is one way and scrubbed

The system MUST refresh development only from a production export, MUST refuse to target production, and MUST rewrite contact emails and phone numbers before the copy is used.

#### Scenario: An unclassified contact column exists

- **WHEN** the refresh finds a contact-like column it does not know
- **THEN** it fails and the copy is not marked ready
