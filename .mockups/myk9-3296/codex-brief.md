# Design critique brief: MYK9-3296 phone entry wizard, class step and closed screen

Read-only. Do not edit any files.

Files in this folder: mockup.html (interactive; the dark bar at the top holds mockup controls) and shots/*.png. shots/compare-*.png show today's screen beside the proposed one. today-*.png are real captures of the running app at 390x844.

Context: myK9Show dog-sport entry app. Code: apps/myk9show/src/components/shows/RegistrationWorkflow/ (ClassSelectionStep*.tsx, RegistrationWizardShell.tsx, EntriesPanel/, DogHandlerSection.tsx, HandlerClashSection.tsx) and pages/RegistrationWizardPage/EntriesClosedNotice.tsx. Read docs/INTENT.md (Exhibitor: "This respects my time") and the INTENT comments in those files. Many exhibitors are older or occasional users. No emojis. Preserve functionality and guards.

Issue: "Mobile entry wizard: first class is below the fold even with one dog, and closed registration still shows progress. Keep the active dog identified, simplify the single-dog header, retain explicit switching for multiple dogs, make novice guidance available inline on demand. At 390px show the first selectable class without scrolling. Keep truthful blockers, totals, save progress and handler guidance accessible at 320px and 150% text. Remove step progress from the closed state, retaining secretary help and return to show. Cover long titles, multiple trials and eligibility errors."

Please critique as a senior product designer and accessibility reviewer: what would confuse an older occasional exhibitor, what existing behavior or information was lost, any wording that is untrue against the code, and layout problems at 320px, 150% text, dark mode and desktop. Give a prioritized list: must change / should change / fine as is. Be concise and concrete.
