export type TrackedOutcome = "home" | "draw" | "away";

export function isTrackedOutcome(value: string): value is TrackedOutcome {
	return value === "home" || value === "draw" || value === "away";
}

export const PROBABILITY_BUCKETS = [
	{ label: "50–55%", min: 0.5, max: 0.55 },
	{ label: "55–60%", min: 0.55, max: 0.6 },
	{ label: "60–65%", min: 0.6, max: 0.65 },
	{ label: "65–70%", min: 0.65, max: 0.7 },
	{ label: "70%+", min: 0.7, max: Number.POSITIVE_INFINITY },
] as const;

export function getTrackedOutcome(
	probabilities: Record<TrackedOutcome, number>,
): { selection: TrackedOutcome; probability: number } | null {
	const outcomes: TrackedOutcome[] = ["home", "draw", "away"];
	const highest = outcomes.reduce((best, outcome) =>
		probabilities[outcome] > probabilities[best] ? outcome : best,
	);
	const probability = probabilities[highest];
	if (!Number.isFinite(probability) || probability <= 0.5) return null;
	return { selection: highest, probability };
}

export function getProbabilityBucketIndex(probability: number): number | null {
	if (!Number.isFinite(probability) || probability <= 0.5 || probability > 1) {
		return null;
	}
	const index = PROBABILITY_BUCKETS.findIndex(
		(bucket) => probability >= bucket.min && probability < bucket.max,
	);
	return index === -1 ? null : index;
}

export function isTrackedOutcomeCorrect(
	selection: TrackedOutcome,
	homeGoals: number,
	awayGoals: number,
): boolean {
	if (selection === "home") return homeGoals > awayGoals;
	if (selection === "away") return awayGoals > homeGoals;
	return homeGoals === awayGoals;
}

export function getPredictedTeam(
	selection: TrackedOutcome,
	homeTeam: string,
	awayTeam: string,
): string | null {
	if (selection === "home") return homeTeam;
	if (selection === "away") return awayTeam;
	return null;
}
