## ADDED Requirements

### Requirement: Development and production are isolated

The development site MUST use its own Supabase project, Stripe test mode and no SMS delivery, MUST send email only to approved tester addresses, and MUST NOT read or write the production database.

#### Scenario: A change is tried on the development site

- **WHEN** a migration and front-end change are deployed to development and exercised
- **THEN** the production database and deployment are unchanged

### Requirement: The development site is for invited testers

The system SHALL allow sign-in on `dev.myk9show.com` only to accounts created by the operator, SHALL send `noindex`, SHALL show a practice-site banner, and MUST hold made-up data only while its public pages are open to signed-out visitors.

#### Scenario: A stranger tries to create an account

- **WHEN** a visitor without an invitation signs up
- **THEN** no account is created

#### Scenario: Production data is proposed for the development site

- **WHEN** a refresh from production is planned
- **THEN** it does not run until the site is closed to signed-out visitors

### Requirement: Development email reaches approved testers only

The system MUST send email from any hosted project other than production only to addresses on the approved list, and MUST send none when the list is empty.

#### Scenario: A message is addressed to someone not on the list

- **WHEN** the development site would email them
- **THEN** nothing is sent to that address

### Requirement: Production releases a tested commit

The system SHALL refuse a production front-end, migration or Edge Function release unless it runs from a commit that was deployed to development, including that commit's migrations and functions.

#### Scenario: Commit was never on development

- **WHEN** a production release is requested for it
- **THEN** the release fails before anything is published

#### Scenario: main moved after testing

- **WHEN** another migration merges after the tested commit and a production release is run
- **THEN** only the tested commit's migrations and functions are released

### Requirement: No weekend production releases without approval

The system SHALL refuse production front-end, migration and Edge Function releases from Friday 18:00 to Monday 06:00 America/Chicago unless the owner's typed approval is supplied, and SHALL record that approval.

#### Scenario: Saturday release without approval

- **WHEN** a production release is started on Saturday without approval
- **THEN** it is refused

#### Scenario: Saturday emergency with approval

- **WHEN** the owner types an approval for lost data, payments or scoring, outside a show freeze
- **THEN** the release proceeds and the approval is recorded

#### Scenario: Weekend approval during a show freeze

- **WHEN** a release is started with that approval while a show freeze also applies
- **THEN** only what the freeze allows (an emergency rollback or a feature-flag flip) may proceed

#### Scenario: Development during the weekend

- **WHEN** a development deployment is started on Saturday
- **THEN** it proceeds

### Requirement: Refresh is one way and scrubbed

The system MUST refresh development only from a production export, MUST refuse to target production, and MUST rewrite contact emails and phone numbers and remove production sign-in material before any of the copy is readable. Any other path, including a recovery drill, MUST NOT leave production data in the development project.

#### Scenario: An unclassified contact column exists

- **WHEN** the refresh finds a contact-like column it does not know
- **THEN** the restore rolls back and scheduled jobs stay off

#### Scenario: The drill project is kept

- **WHEN** a recovery drill ends and its project is kept for development
- **THEN** it holds no restored production data

#### Scenario: A production session or password is used after a refresh

- **WHEN** it is presented to the development project
- **THEN** it is refused
