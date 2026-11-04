import { Prisma } from "@prisma/client";
import { calculateNewElos } from "@/lib/math/calcElo";
import type { CompetitionType } from "@/lib/math/eloTypes";
import { normalizeTeamName } from "@/lib/math/teamIdentity";
import { prisma } from "@/lib/db";
import { isOddsLeagueKey } from "@/lib/odds-leagues";
import { archiveDailyApiFootballHistory } from "@/lib/services/matchHistoryCache";
import {
	fetchFinishedFixtures,
	type ApiFootballFinishedFixture,
} from "@/lib/services/apiFootball";
import { settleFinishedForecasts } from "@/lib/services/probabilityTracking";

export type EloSyncSummary = {
	fetchedCount: number;
	archivedHistoryCount: number;
	settledForecastCount: number;
	processedCount: number;
	duplicateCount: number;
	unmatchedCount: number;
	ignoredBeforeSnapshotCount: number;
	unmatchedTeams: string[];
};

type EloTeamRecord = {
	id: string;
	teamName: string;
	elo: number;
	initialElo: number;
	initialEloAt: Date | null;
	apiTeamId: number | null;
	originalElo: number;
	originalApiTeamId: number | null;
};

type StoredEloMatch = {
	id: string;
	apiFixtureId: number;
	apiLeagueId: number;
	leagueName: string;
	competitionKey: string;
	playedAt: Date;
	homeTeamId: string;
	awayTeamId: string;
	homeGoals: number;
	awayGoals: number;
	competitionType: CompetitionType;
	homeEloBefore: number;
	awayEloBefore: number;
	homeEloAfter: number;
	awayEloAfter: number;
};

type MatchToReplay = Omit<StoredEloMatch, "id"> & {
	id: string | null;
	isNew: boolean;
};

function isPrismaError(
	error: unknown,
	code: string,
): error is Prisma.PrismaClientKnownRequestError {
	return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function createTeamIndexes(teams: EloTeamRecord[]) {
	const byApiId = new Map<number, EloTeamRecord>();
	const byNormalizedName = new Map<string, EloTeamRecord | null>();

	for (const team of teams) {
		if (team.apiTeamId !== null) byApiId.set(team.apiTeamId, team);
		const normalizedName = normalizeTeamName(team.teamName);
		if (byNormalizedName.has(normalizedName)) {
			byNormalizedName.set(normalizedName, null);
		} else {
			byNormalizedName.set(normalizedName, team);
		}
	}

	return { byApiId, byNormalizedName };
}

function resolveFixtureTeams(
	fixture: ApiFootballFinishedFixture,
	indexes: ReturnType<typeof createTeamIndexes>,
): { home: EloTeamRecord | null; away: EloTeamRecord | null } {
	const resolve = (apiTeamId: number, teamName: string) => {
		const team =
			indexes.byApiId.get(apiTeamId) ??
			indexes.byNormalizedName.get(normalizeTeamName(teamName)) ??
			null;
		if (!team || (team.apiTeamId !== null && team.apiTeamId !== apiTeamId)) {
			return null;
		}
		return team;
	};

	const home = resolve(fixture.homeTeamId, fixture.homeTeamName);
	const away = resolve(fixture.awayTeamId, fixture.awayTeamName);
	return { home, away };
}

function isAfterTeamSnapshots(
	playedAt: Date,
	home: EloTeamRecord,
	away: EloTeamRecord,
): boolean {
	const latestSnapshot = Math.max(
		home.initialEloAt?.getTime() ?? Number.NEGATIVE_INFINITY,
		away.initialEloAt?.getTime() ?? Number.NEGATIVE_INFINITY,
	);
	return playedAt.getTime() >= latestSnapshot;
}

async function replayEloHistory(
	fixtures: ApiFootballFinishedFixture[],
): Promise<
	Omit<
		EloSyncSummary,
		"fetchedCount" | "archivedHistoryCount" | "settledForecastCount"
	>
> {
	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			return await prisma.$transaction(
				async (transaction) => {
					const teams = await transaction.eloTeam.findMany({
						select: {
							id: true,
							teamName: true,
							elo: true,
							initialElo: true,
							initialEloAt: true,
							apiTeamId: true,
						},
					});
					if (teams.length === 0) {
						throw new Error(
							"Não existem equipas Elo na base de dados. Executa primeiro a importação inicial do CSV.",
						);
					}

					const teamRecords: EloTeamRecord[] = teams.map((team) => ({
						...team,
						originalElo: team.elo,
						originalApiTeamId: team.apiTeamId,
					}));
					const teamsById = new Map(teamRecords.map((team) => [team.id, team]));
					const indexes = createTeamIndexes(teamRecords);
					const storedMatches: StoredEloMatch[] =
						await transaction.eloMatch.findMany({
							select: {
								id: true,
								apiFixtureId: true,
								apiLeagueId: true,
								leagueName: true,
								competitionKey: true,
								playedAt: true,
								homeTeamId: true,
								awayTeamId: true,
								homeGoals: true,
								awayGoals: true,
								competitionType: true,
								homeEloBefore: true,
								awayEloBefore: true,
								homeEloAfter: true,
								awayEloAfter: true,
							},
							orderBy: [{ playedAt: "asc" }, { apiFixtureId: "asc" }],
						});
					const storedByFixtureId = new Set(
						storedMatches.map((match) => match.apiFixtureId),
					);
					const summary: Omit<
						EloSyncSummary,
						"fetchedCount" | "archivedHistoryCount" | "settledForecastCount"
					> = {
						processedCount: 0,
						duplicateCount: 0,
						unmatchedCount: 0,
						ignoredBeforeSnapshotCount: 0,
						unmatchedTeams: [],
					};
					const matchesToReplay: MatchToReplay[] = storedMatches.map(
						(match) => ({ ...match, isNew: false }),
					);

					for (const fixture of fixtures) {
						if (
							!isOddsLeagueKey(fixture.competitionKey) &&
							fixture.competitionKey !== "football_england_efl_cup"
						) {
							continue;
						}
						if (storedByFixtureId.has(fixture.fixtureId)) {
							summary.duplicateCount += 1;
							continue;
						}

						const resolved = resolveFixtureTeams(fixture, indexes);
						if (
							resolved.home &&
							resolved.away &&
							resolved.home.id === resolved.away.id
						) {
							summary.unmatchedCount += 1;
							if (summary.unmatchedTeams.length < 20) {
								summary.unmatchedTeams.push(
									`${fixture.homeTeamName} vs ${fixture.awayTeamName}`,
								);
							}
							continue;
						}
						if (resolved.home) {
							resolved.home.apiTeamId = fixture.homeTeamId;
							indexes.byApiId.set(fixture.homeTeamId, resolved.home);
						}
						if (resolved.away) {
							resolved.away.apiTeamId = fixture.awayTeamId;
							indexes.byApiId.set(fixture.awayTeamId, resolved.away);
						}
						if (
							!resolved.home ||
							!resolved.away
						) {
							summary.unmatchedCount += 1;
							if (summary.unmatchedTeams.length < 20) {
								summary.unmatchedTeams.push(
									`${fixture.homeTeamName} vs ${fixture.awayTeamName}`,
								);
							}
							continue;
						}

						const playedAt = new Date(fixture.playedAt);
						if (
							!isAfterTeamSnapshots(
								playedAt,
								resolved.home,
								resolved.away,
							)
						) {
							summary.ignoredBeforeSnapshotCount += 1;
							continue;
						}

						matchesToReplay.push({
							id: null,
							apiFixtureId: fixture.fixtureId,
							apiLeagueId: fixture.leagueId,
							leagueName: fixture.leagueName,
							competitionKey: fixture.competitionKey,
							playedAt,
							homeTeamId: resolved.home.id,
							awayTeamId: resolved.away.id,
							homeGoals: fixture.homeGoals,
							awayGoals: fixture.awayGoals,
							competitionType: fixture.competitionType,
							homeEloBefore: 0,
							awayEloBefore: 0,
							homeEloAfter: 0,
							awayEloAfter: 0,
							isNew: true,
						});
						storedByFixtureId.add(fixture.fixtureId);
					}

					matchesToReplay.sort(
						(first, second) =>
							first.playedAt.getTime() - second.playedAt.getTime() ||
							first.apiFixtureId - second.apiFixtureId,
					);

					const ratings = new Map(
						teamRecords.map((team) => [team.id, team.initialElo]),
					);
					const newMatches: Omit<StoredEloMatch, "id">[] = [];
					const changedMatches: {
						id: string;
						homeEloBefore: number;
						awayEloBefore: number;
						homeEloAfter: number;
						awayEloAfter: number;
					}[] = [];

					for (const match of matchesToReplay) {
						const homeTeam = teamsById.get(match.homeTeamId);
						const awayTeam = teamsById.get(match.awayTeamId);
						if (!homeTeam || !awayTeam) {
							throw new Error(
								"Um jogo Elo referencia uma equipa que já não existe.",
							);
						}
						if (!isAfterTeamSnapshots(match.playedAt, homeTeam, awayTeam)) {
							continue;
						}

						const homeEloBefore = ratings.get(match.homeTeamId);
						const awayEloBefore = ratings.get(match.awayTeamId);
						if (homeEloBefore === undefined || awayEloBefore === undefined) {
							throw new Error("Não foi possível reconstruir os ratings Elo.");
						}
						const result = calculateNewElos({
							homeElo: homeEloBefore,
							awayElo: awayEloBefore,
							homeGoals: match.homeGoals,
							awayGoals: match.awayGoals,
							competitionType: match.competitionType,
						});
						ratings.set(match.homeTeamId, result.newHomeElo);
						ratings.set(match.awayTeamId, result.newAwayElo);

						if (match.isNew) {
							newMatches.push({
								apiFixtureId: match.apiFixtureId,
								apiLeagueId: match.apiLeagueId,
								leagueName: match.leagueName,
								competitionKey: match.competitionKey,
								playedAt: match.playedAt,
								homeTeamId: match.homeTeamId,
								awayTeamId: match.awayTeamId,
								homeGoals: match.homeGoals,
								awayGoals: match.awayGoals,
								competitionType: match.competitionType,
								homeEloBefore,
								awayEloBefore,
								homeEloAfter: result.newHomeElo,
								awayEloAfter: result.newAwayElo,
							});
						} else if (
							match.homeEloBefore !== homeEloBefore ||
							match.awayEloBefore !== awayEloBefore ||
							match.homeEloAfter !== result.newHomeElo ||
							match.awayEloAfter !== result.newAwayElo
						) {
							if (match.id === null) {
								throw new Error("O jogo existente não tem um ID de base de dados.");
							}
							changedMatches.push({
								id: match.id,
								homeEloBefore,
								awayEloBefore,
								homeEloAfter: result.newHomeElo,
								awayEloAfter: result.newAwayElo,
							});
						}
					}

					for (const team of teamRecords) {
						team.elo = ratings.get(team.id) ?? team.initialElo;
					}
					const changedTeams = teamRecords.filter(
						(team) =>
							team.elo !== team.originalElo ||
							team.apiTeamId !== team.originalApiTeamId,
					);

					if (newMatches.length > 0) {
						await transaction.eloMatch.createMany({ data: newMatches });
					}
					await Promise.all(
						changedMatches.map((match) =>
							transaction.eloMatch.update({
								where: { id: match.id },
								data: {
									homeEloBefore: match.homeEloBefore,
									awayEloBefore: match.awayEloBefore,
									homeEloAfter: match.homeEloAfter,
									awayEloAfter: match.awayEloAfter,
								},
							}),
						),
					);
					await Promise.all(
						changedTeams.map((team) =>
							transaction.eloTeam.update({
								where: { id: team.id },
								data: {
									elo: team.elo,
									apiTeamId: team.apiTeamId,
								},
							}),
						),
					);

					summary.processedCount = newMatches.length;
					return summary;
				},
				{ isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
			);
		} catch (error) {
			if (
				(isPrismaError(error, "P2002") || isPrismaError(error, "P2034")) &&
				attempt < 2
			) {
				continue;
			}
			throw error;
		}
	}

	throw new Error("Não foi possível sincronizar o histórico Elo após várias tentativas.");
}

export async function syncEloResults(): Promise<EloSyncSummary> {
	const fixtures = await fetchFinishedFixtures();
	const archivedHistoryCount = await archiveDailyApiFootballHistory(fixtures);
	const summary = await replayEloHistory(fixtures);
	const settledForecastCount = await settleFinishedForecasts(fixtures);
	return {
		fetchedCount: fixtures.length,
		archivedHistoryCount,
		...summary,
		settledForecastCount,
	};
}
