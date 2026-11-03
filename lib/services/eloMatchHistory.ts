import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { HistoricalMatch, HistoryCompetitionKey } from "@/lib/math/matchConfidence";
import { isOddsLeagueKey } from "@/lib/odds-leagues";

export type RecentTeamEloMatch = {
	id: string;
	playedAt: Date;
	processedAt: Date;
	opponentTeamId: string;
	opponentTeamName: string;
	goalsScored: number;
	goalsConceded: number;
	result: "win" | "draw" | "loss";
	teamEloBefore: number;
	teamEloAfter: number;
	opponentEloBefore: number;
	opponentEloAfter: number;
};

type EloHistoryRow = {
	id: string;
	apiFixtureId: number;
	apiLeagueId: number;
	competitionKey: string;
	competitionType: HistoricalMatch["competitionType"];
	playedAt: Date;
	homeTeam: string;
	awayTeam: string;
	homeGoals: number;
	awayGoals: number;
	homeEloBefore: number;
	awayEloBefore: number;
};

function getHistoryCompetitionKey(match: EloHistoryRow): HistoryCompetitionKey {
	if (isOddsLeagueKey(match.competitionKey)) return match.competitionKey;
	if (match.competitionKey === "football_england_efl_cup") {
		return match.competitionKey;
	}
	return `api-football:${match.apiLeagueId}`;
}

export async function getRecentEloHistoryForTeams(
	teamIds: readonly string[],
	limit = 10,
	now = new Date(),
): Promise<HistoricalMatch[]> {
	const uniqueTeamIds = [...new Set(teamIds.filter(Boolean))];
	if (uniqueTeamIds.length === 0) return [];
	if (!Number.isInteger(limit) || limit < 1) {
		throw new RangeError("O limite de jogos tem de ser um inteiro positivo.");
	}

	const rows = await prisma.$queryRaw<EloHistoryRow[]>(
		Prisma.sql`
			WITH ranked_matches AS (
				SELECT
					match."id" AS "matchId",
					ROW_NUMBER() OVER (
						PARTITION BY match."homeTeamId"
						ORDER BY match."playedAt" DESC, match."id" DESC
					) AS "teamRank"
				FROM "EloMatch" AS match
				WHERE match."homeTeamId" IN (${Prisma.join(uniqueTeamIds)})
					AND match."playedAt" <= ${now}
					AND match."processedAt" <= ${now}
				UNION ALL
				SELECT
					match."id" AS "matchId",
					ROW_NUMBER() OVER (
						PARTITION BY match."awayTeamId"
						ORDER BY match."playedAt" DESC, match."id" DESC
					) AS "teamRank"
				FROM "EloMatch" AS match
				WHERE match."awayTeamId" IN (${Prisma.join(uniqueTeamIds)})
					AND match."playedAt" <= ${now}
					AND match."processedAt" <= ${now}
			),
			recent_matches AS (
				SELECT DISTINCT "matchId"
				FROM ranked_matches
				WHERE "teamRank" <= ${limit}
			)
			SELECT
				match."id",
				match."apiFixtureId",
				match."apiLeagueId",
				match."competitionKey",
				match."competitionType",
				match."playedAt",
				home."teamName" AS "homeTeam",
				away."teamName" AS "awayTeam",
				match."homeGoals",
				match."awayGoals",
				match."homeEloBefore",
				match."awayEloBefore"
			FROM recent_matches AS recent
			INNER JOIN "EloMatch" AS match ON match."id" = recent."matchId"
			INNER JOIN "EloTeam" AS home ON home."id" = match."homeTeamId"
			INNER JOIN "EloTeam" AS away ON away."id" = match."awayTeamId"
			ORDER BY match."playedAt" DESC, match."id" DESC
		`,
	);

	return rows.map((match) => ({
		id: `api-football:${match.apiFixtureId}`,
		startsAt: match.playedAt.toISOString(),
		homeTeam: match.homeTeam,
		awayTeam: match.awayTeam,
		homeGoals: match.homeGoals,
		awayGoals: match.awayGoals,
		competitionKey: getHistoryCompetitionKey(match),
		source: "API-Football",
		competitionType: match.competitionType ?? undefined,
		homeEloBefore: match.homeEloBefore,
		awayEloBefore: match.awayEloBefore,
	}));
}

export async function getRecentTeamEloMatches(
	teamId: string,
	limit = 5,
	now = new Date(),
): Promise<RecentTeamEloMatch[]> {
	if (!teamId.trim()) {
		throw new Error("É necessário indicar o ID da equipa.");
	}
	if (!Number.isInteger(limit) || limit < 1) {
		throw new RangeError("O limite de jogos tem de ser um inteiro positivo.");
	}

	const matches = await prisma.eloMatch.findMany({
		where: {
			OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
			playedAt: { lte: now },
			processedAt: { lte: now },
		},
		include: {
			homeTeam: { select: { teamName: true } },
			awayTeam: { select: { teamName: true } },
		},
		orderBy: [{ playedAt: "desc" }, { processedAt: "desc" }, { id: "desc" }],
		take: limit,
	});

	return matches
		.map((match): RecentTeamEloMatch => {
			const isHome = match.homeTeamId === teamId;
			const goalsScored = isHome ? match.homeGoals : match.awayGoals;
			const goalsConceded = isHome ? match.awayGoals : match.homeGoals;

			return {
				id: match.id,
				playedAt: match.playedAt,
				processedAt: match.processedAt,
				opponentTeamId: isHome ? match.awayTeamId : match.homeTeamId,
				opponentTeamName: isHome
					? match.awayTeam.teamName
					: match.homeTeam.teamName,
				goalsScored,
				goalsConceded,
				result:
					goalsScored === goalsConceded
						? "draw"
						: goalsScored > goalsConceded
							? "win"
							: "loss",
				teamEloBefore: isHome ? match.homeEloBefore : match.awayEloBefore,
				teamEloAfter: isHome ? match.homeEloAfter : match.awayEloAfter,
				opponentEloBefore: isHome ? match.awayEloBefore : match.homeEloBefore,
				opponentEloAfter: isHome ? match.awayEloAfter : match.homeEloAfter,
			};
		})
		.reverse();
}
