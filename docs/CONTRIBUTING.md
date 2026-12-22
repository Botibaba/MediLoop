# Milestone 2 contribution plan

Developer B should fork or branch the canonical repository using their own GitHub identity. Keep F01/F02 stable, add tests and migrations, and submit one feature PR per module.

- feature/m2-shortage-forecast: consume inventory and inventory_movements; estimate positive daily demand and days cover; unknown data stays unknown.
- feature/m2-prescription-timeline: private demo-only image storage, OCR candidate text and explicit exact SKU confirmation; no dosing or substitution logic.
- feature/m2-refill-monitor: use sample user-confirmed consumption and remaining quantity to estimate potential gap; link to planner.

Require CI, review, and preview deployment before merging to main. Never commit .env files, passwords, actual prescriptions or medical records.
