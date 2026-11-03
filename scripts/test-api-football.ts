import assert from "node:assert/strict";
import {
	getFixtureDates,
	parseFinishedFixtures,
} from "@/lib/services/apiFootball";

assert.deepEqual(
	getFixtureDates(new Date("2026-07-01T22:30:00.000Z")),
	["2026-06-30", "2026-07-01"],
);
assert.deepEqual(
	getFixtureDates(new Date("2026-01-02T23:30:00.000Z")),
	["2026-01-01", "2026-01-02"],
);

const fixtures = parseFinishedFixtures({
	errors: {},
	response: [
		{
			fixture: {
				id: 123,
				date: "2026-11-02T20:00:00+00:00",
				status: { short: "FT" },
			},
			league: {
				id: 39,
				name: "Premier League",
				country: "England",
				type: "League",
			},
			teams: {
				home: { id: 42, name: "Arsenal" },
				away: { id: 50, name: "Manchester City" },
			},
			goals: { home: 2, away: 1 },
		},
		{
			fixture: {
				id: 125,
				date: "2026-11-02T18:00:00+00:00",
				status: { short: "FT" },
			},
			league: {
				id: 40,
				name: "Championship",
				country: "England",
				type: "League",
			},
			teams: {
				home: { id: 60, name: "Stoke City" },
				away: { id: 61, name: "Lincoln City" },
			},
			goals: { home: 1, away: 0 },
		},
		{
			fixture: {
				id: 124,
				date: "2026-11-02T22:00:00+00:00",
				status: { short: "NS" },
			},
			league: {
				id: 39,
				name: "Premier League",
				country: "England",
				type: "League",
			},
			teams: {
				home: { id: 42, name: "Arsenal" },
				away: { id: 50, name: "Manchester City" },
			},
			goals: { home: null, away: null },
		},
	],
});
assert.equal(fixtures.length, 2);
assert.equal(fixtures[0].competitionKey, "soccer_epl");
assert.equal(fixtures[0].competitionType, "LEAGUE");
assert.equal(fixtures[0].homeGoals, 2);
assert.equal(fixtures[1].competitionKey, "soccer_efl_champ");
assert.equal(fixtures[1].leagueId, 40);

assert.throws(
	() => parseFinishedFixtures({ errors: { token: "invalid" }, response: [] }),
	/A API-Football devolveu erros/,
);

console.info("API-Football parser tests passed.");
