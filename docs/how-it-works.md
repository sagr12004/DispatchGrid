# How it works

The company offers electrical, plumbing, and AC work across service zones. Sample zones for the demo are Mysore North, Mysore South, Bangalore East, and Bangalore West. The engine is not limited to those names.

## The three questions

A recommendation is made only after all three are answered:

1. Is this technician qualified and allowed in this zone?
2. Can they actually finish the job inside the shift, the time window, and the travel gap?
3. Is giving them this job the best feasible plan for the whole horizon?

## Customer

The customer sees three service categories. Each category has a description, the kinds of work inside it, and a request button. There is no list of technicians.

The request collects name, mobile number, email, category, problem, description, address, latitude and longitude, preferred date and time window, urgency answers, safety notes, and optional photos. The system creates a job id and stores the job as `PENDING`.

The customer immediately gets an acknowledgement in the app, on WhatsApp, and by SMS. That message says the request was received. It does not name a technician.

## Company

The dispatcher sees an in-app alert in the matching category. Example: "New electrical service request received from Mysore." The company is not texted and is not sent a WhatsApp message.

Opening the request does not show every technician in every city. The desk shows people who:

- have the required skill, and an approved skill when company policy requires it
- serve that zone, or an allowed neighboring zone
- have a shift that can hold the job
- are not blocked by an overlap, a break, or an unavailable period

Each rejected person has a reason, such as missing skill, pending verification, outside the zone, off shift, overlap, or unable to meet the deadline.

## Routing, then optimization

PostGIS answers "who is inside this zone or this radius." pgRouting answers "how many road minutes is the drive," using the OpenStreetMap road graph stored in the same database. Before that graph is imported, a distance-based estimate is stored and labeled `ESTIMATE`. The screen must not call that estimate a road route. Neither source knows live traffic.

A score ranks the eligible people using travel, deadline risk, workload, and how much the existing plan would change. Round-robin only breaks a near tie. It cannot override a skill, a safety rule, or a deadline.

CP-SAT then looks at the open jobs together, including two emergencies that want the same hour. It may assign both to different people, assign one, or leave one unassigned. Completed work and work already in progress stay where they are.

The dispatcher sees the recommended person, alternatives, travel, start and end, the deadline, the score, and why others were rejected. They confirm, choose another eligible person, run again, or override with a written reason.

The save rechecks availability inside a transaction. Only after that save:

- the technician gets an in-app job alert
- the customer gets the technician and the arrival estimate in the app, on WhatsApp, and by SMS

## After assignment

The technician accepts or rejects, travels, starts, and completes. The customer sees those updates in the app and on the phone. After completion they can leave one review.

## When nobody is free

1. Search qualified people in the customer's zone.
2. Search allowed neighboring zones.
3. Compute travel, by road once the pgRouting graph is loaded.
4. Look for the earliest later slot that fits.
5. Consider moving other jobs that have not started.
6. Use overtime or on-call only if company policy allows it.
7. Show the dispatcher the real options.
8. If nothing fits, keep the job `UNASSIGNED` with a specific reason and escalate it. Do not invent an assignment.

## Disruptions

| Situation | What the system does |
| --- | --- |
| Everyone nearby is busy | Neighbor zones, then a later slot, then recovery of not-started jobs. Otherwise unassigned with a reason. |
| A technician is off for the day | They are removed from eligibility. Their future jobs are re-planned. Work already in progress is not reassigned by the solver. |
| They become unavailable after accepting | Future jobs on that person are recovered. The in-progress job is protected and flagged for the dispatcher. |
| They reject the assignment | That job returns to the pool. The rest of the horizon is re-optimized. The customer is told about the change. |
| A new emergency arrives | It joins the same horizon. It does not automatically kick a job that is already in progress. |
| Two urgent jobs want one person | Both stay in one solve. The run explains who was chosen and why the other slipped or moved. |
| They cannot arrive before the deadline | That candidate is rejected with a travel reason. If nobody can, the job stays unassigned and the dispatcher is told the target cannot be met. |
| The job runs long | The end time updates. Later, not-started jobs on that person are re-checked. |
| They finish early | Later jobs may move forward if the new plan is better and does not break windows. |
| Nobody has the skill | `IMPOSSIBLE_WITH_CURRENT_RESOURCES`, reason "no technician with the required skill." |
| No future slot fits | `CURRENTLY_INFEASIBLE` or `PENDING_REVIEW`, with the constraint that failed. The job stays in the queue. |

Recovery records the schedule before and after: what moved, what stayed, and why any job is still unassigned.

## Demo story

A customer in Mysore requests electrical work. The dispatcher sees it in Electrical Requests. Eligible electricians are filtered. Travel estimates feed the solver. The dispatcher confirms. The technician sees the job in the app. The customer receives the confirmation on WhatsApp and SMS. The job is completed and reviewed.

Then that technician is marked unavailable. Future jobs are re-planned. Completed and in-progress jobs stay. The desk shows the difference, and the affected customer is notified.
