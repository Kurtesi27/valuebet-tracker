import assert from "node:assert/strict";
import {
	getPredictedTeam,
	getProbabilityBucketIndex,
	getTrackedOutcome,
	isTrackedOutcomeCorrect,
} from "@/lib/math/probabilityTracking";

assert.deepEqual(
	getTrackedOutcome({ home: 0.56, draw: 0.27, away: 0.17 }),
	{ selection: "home", probability: 0.56 },
);
assert.deepEqual(
	getTrackedOutcome({ home: 0.22, draw: 0.53, away: 0.25 }),
	{ selection: "draw", probability: 0.53 },
);
assert.deepEqual(
	getTrackedOutcome({ home: 0.18, draw: 0.25, away: 0.57 }),
	{ selection: "away", probability: 0.57 },
);
assert.equal(getTrackedOutcome({ home: 0.5, draw: 0.3, away: 0.2 }), null);
assert.equal(getTrackedOutcome({ home: 0.4, draw: 0.3, away: 0.3 }), null);

assert.equal(getPredictedTeam("away", "Slavia Praha", "Arsenal"), "Arsenal");
assert.equal(getPredictedTeam("home", "Arsenal", "Slavia Praha"), "Arsenal");
assert.equal(getPredictedTeam("draw", "Arsenal", "Slavia Praha"), null);

assert.equal(getProbabilityBucketIndex(0.5), null);
assert.equal(getProbabilityBucketIndex(0.5499), 0);
assert.equal(getProbabilityBucketIndex(0.55), 1);
assert.equal(getProbabilityBucketIndex(0.6), 2);
assert.equal(getProbabilityBucketIndex(0.65), 3);
assert.equal(getProbabilityBucketIndex(0.7), 4);
assert.equal(getProbabilityBucketIndex(1), 4);
assert.equal(getProbabilityBucketIndex(1.01), null);

assert.equal(isTrackedOutcomeCorrect("home", 2, 1), true);
assert.equal(isTrackedOutcomeCorrect("home", 0, 1), false);
assert.equal(isTrackedOutcomeCorrect("draw", 1, 1), true);
assert.equal(isTrackedOutcomeCorrect("draw", 2, 1), false);
assert.equal(isTrackedOutcomeCorrect("away", 0, 1), true);
assert.equal(isTrackedOutcomeCorrect("away", 1, 0), false);

console.info("Probability tracking tests passed.");
