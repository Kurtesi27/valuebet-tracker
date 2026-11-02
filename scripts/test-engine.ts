import assert from "node:assert/strict";
import {
	calculateConsensusFairProbabilities,
	calculateExpectedValue,
	calculateKellyStake,
	calculateMatchProbabilities,
} from "@/lib/math/bettingEngine";

const probabilities = calculateMatchProbabilities(1.85, 1.05);
assert.ok(probabilities.homeProb > 0);
assert.ok(probabilities.drawProb > 0);
assert.ok(probabilities.awayProb > 0);
assert.ok(
	Math.abs(
		probabilities.homeProb + probabilities.drawProb + probabilities.awayProb - 1,
	) < 1e-10,
);

const consensus = calculateConsensusFairProbabilities([
	{ homeOdd: 1.8, drawOdd: 3.6, awayOdd: 4.2 },
	{ homeOdd: 1.95, drawOdd: 3.5, awayOdd: 3.9 },
]);
assert.ok(consensus);
assert.ok(
	Math.abs(consensus.homeProb + consensus.drawProb + consensus.awayProb - 1) <
		1e-10,
);

const expectedValue = calculateExpectedValue(1.95, consensus.homeProb);
assert.ok(Number.isFinite(expectedValue.expectedValue));

const stake = calculateKellyStake(500, 1.95, consensus.homeProb);
assert.ok(Number.isFinite(stake.stake));
assert.ok(stake.stake >= 0);
assert.ok(stake.stake <= 15);

console.info("Betting engine tests passed.");
