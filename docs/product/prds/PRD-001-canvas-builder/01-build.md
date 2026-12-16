# PRD-001 Canvas builder · 01 Build

> Load this when you build or change the palette, drag and drop, nesting, connecting, moving, deleting or undo. Read with ./README.md (non-goals, rows across steps, open questions).

Scenario: the learner drags a VPC into a Region, two AZs into the VPC, a subnet into each AZ, an EC2 instance into a subnet, then connects an ALB to it.

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-001.1 | The palette shall list every available component grouped by category (Network, Compute, Data, Messaging, Edge), with a search box that filters by name and alias. | e2e: type "load" in search, assert ALB and NLB listed and EC2 hidden | skeleton | narration |
| REQ-001.2 | While a component is dragged, the canvas shall highlight every container that accepts it and dim the rest. | e2e: drag a subnet, assert AZ containers highlighted and Region container dimmed | skeleton | narration: "deixar claro os boundaries" |
| REQ-001.3 | When a component is dropped on a container that accepts it, the canvas shall place it as that container's child, drawn inside its boundary. | e2e: drop EC2 on a subnet, assert the node's parent is the subnet and its box lies inside it | skeleton | narration |
| REQ-001.4 | If a component is dropped where the rules forbid it, then the canvas shall return it to the palette and show the rule's explanation with a link to its lesson. | e2e: drop EC2 directly on a VPC, assert node absent and a message naming "EC2 must be launched in a subnet" | skeleton | narration |
| REQ-001.5 | When the learner drags from one node's handle to another node, the canvas shall create the edge only if the rules allow that connection, and otherwise show the rule's explanation. | e2e: connect ALB → EC2 succeeds; connect S3 → RDS is refused with its reason | skeleton | narration |
| REQ-001.6 | When a container is moved, the canvas shall move its children with it, and a container shall not be resized smaller than the box of its children. | e2e: move a VPC, assert child offsets unchanged; resize below children, assert minimum size kept | skeleton | assumed |
| REQ-001.7 | When the learner deletes a container that has children, the canvas shall ask for confirmation listing what will be removed, and remove the edges that touch removed nodes. | e2e: delete a subnet with an EC2 and an edge, assert dialog lists both, then both gone | skeleton | assumed |
| REQ-001.8 | The canvas shall undo and redo every build and configuration action with Ctrl+Z and Ctrl+Shift+Z, at least 100 steps back. | unit: apply 100 actions, undo 100, assert initial state | skeleton | assumed |
