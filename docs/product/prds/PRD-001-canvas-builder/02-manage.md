# PRD-001 Canvas builder · 02 Manage

> Load this when you build or change the settings panel, the violations panel, or saving and opening designs. Read with ./README.md (non-goals, rows across steps, open questions).

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-001.9 | When a node is selected, the canvas shall open a settings panel with that component's AWS settings (for example instance type, CIDR, Multi-AZ, min/max size), and reject a value the rules forbid with its explanation. | e2e: select a subnet, enter a CIDR outside the VPC CIDR, assert refusal text | skeleton | narration |
| REQ-001.10 | The canvas shall show a violations panel listing every hard-rule violation and warning in the design, and focus the node when an item is clicked. | e2e: import a file with a violation, click its item, assert node selected and in view | skeleton | assumed |
| REQ-001.11 | When the learner saves, the canvas shall download the design as a versioned JSON file, and when a file is opened it shall load it and list its violations instead of refusing it. | unit: save → open round-trip deep-equals; e2e: open a file with a misplaced EC2, assert it loads and the panel lists it | skeleton | owner accepted sheet v1 |
| REQ-001.13 | While the learner edits, the canvas shall autosave to browser storage and offer to restore the last design on the next visit. | e2e: build two nodes, reload, accept restore, assert both nodes | skeleton | assumed |
