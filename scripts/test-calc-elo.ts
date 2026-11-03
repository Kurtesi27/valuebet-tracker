import assert from "node:assert/strict";
import { calculateNewElos } from "../lib/math/calcElo";

const evenMatch = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 1,
	awayGoals: 0,
	competitionType: "LEAGUE",
});
assert.equal(evenMatch.deltaHome, 13);
assert.equal(evenMatch.deltaAway, -13);
assert.equal(evenMatch.newHomeElo, 1513);
assert.equal(evenMatch.newAwayElo, 1487);

const draw = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 2,
	awayGoals: 2,
	competitionType: "LEAGUE",
});
assert.equal(draw.deltaHome, -2);
assert.equal(draw.deltaAway, 2);

const twoGoalMargin = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 2,
	awayGoals: 0,
	competitionType: "LEAGUE",
});
assert.equal(twoGoalMargin.deltaHome, 20);
assert.equal(twoGoalMargin.deltaAway, -20);

const threeGoalMargin = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 3,
	awayGoals: 0,
	competitionType: "LEAGUE",
});
assert.equal(threeGoalMargin.deltaHome, 23);

const fourGoalMargin = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 4,
	awayGoals: 0,
	competitionType: "LEAGUE",
});
assert.equal(fourGoalMargin.deltaHome, 25);

const europeanMatch = calculateNewElos({
	homeElo: 1500,
	awayElo: 1500,
	homeGoals: 1,
	awayGoals: 0,
	competitionType: "EUROPE",
});
assert.equal(europeanMatch.deltaHome, 15);

assert.throws(
	() =>
		calculateNewElos({
			homeElo: 1500,
			awayElo: 1500,
			homeGoals: -1,
			awayGoals: 0,
			competitionType: "LEAGUE",
		}),
	TypeError,
);

console.log("Elo calculation tests passed.");
