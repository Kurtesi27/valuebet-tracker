import type { CompetitionType } from "@/lib/math/eloTypes";

type CalculateNewElosInput = {
	homeElo: number;
	awayElo: number;
	homeGoals: number;
	awayGoals: number;
	competitionType: CompetitionType;
};

type CalculateNewElosResult = {
	newHomeElo: number;
	newAwayElo: number;
	deltaHome: number;
	deltaAway: number;
};

const K_BASE = 30;
const HOME_ADVANTAGE = 45;

const COMPETITION_WEIGHTS: Record<CompetitionType, number> = {
	EUROPE: 1.15,
	LEAGUE: 1.0,
	DOMESTIC_CUP: 0.9,
	LEAGUE_CUP: 0.8,
	FRIENDLY: 0.65,
};

function getGoalMultiplier(goalDifference: number): number {
	if (goalDifference <= 1) return 1.0;
	if (goalDifference === 2) return 1.5;
	return 1.75 + (goalDifference - 3) * 0.125;
}

export function calculateNewElos({
	homeElo,
	awayElo,
	homeGoals,
	awayGoals,
	competitionType,
}: CalculateNewElosInput): CalculateNewElosResult {
	if (!Number.isInteger(homeElo) || !Number.isInteger(awayElo)) {
		throw new TypeError("Team Elo ratings must be integers.");
	}
	if (
		!Number.isInteger(homeGoals) ||
		homeGoals < 0 ||
		!Number.isInteger(awayGoals) ||
		awayGoals < 0
	) {
		throw new TypeError("Match goals must be non-negative integers.");
	}

	const compWeight = COMPETITION_WEIGHTS[competitionType];
	if (compWeight === undefined) {
		throw new TypeError(`Unsupported competition type: ${competitionType}.`);
	}

	const homeEloEffective = homeElo + HOME_ADVANTAGE;
	const expectedHome =
		1 / (1 + 10 ** ((awayElo - homeEloEffective) / 400));
	const expectedAway = 1 - expectedHome;
	const actualHome =
		homeGoals === awayGoals ? 0.5 : homeGoals > awayGoals ? 1 : 0;
	const goalDifference = Math.abs(homeGoals - awayGoals);
	const effectiveK =
		K_BASE *
		compWeight *
		getGoalMultiplier(goalDifference);
	const deltaHome = Math.round(effectiveK * (actualHome - expectedHome));
	const deltaAway = Math.round(
		effectiveK * ((1 - actualHome) - expectedAway),
	);

	return {
		newHomeElo: homeElo + deltaHome,
		newAwayElo: awayElo + deltaAway,
		deltaHome,
		deltaAway,
	};
}
