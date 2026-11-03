import { prisma } from "@/lib/db";
import { normalizeTeamName } from "@/lib/math/teamIdentity";
import { ODDS_LEAGUES } from "@/lib/odds-leagues";

const LEAGUE_COUNTRIES: Record<string, string> = {
	soccer_epl: "ENG",
	soccer_spain_la_liga: "ESP",
	soccer_germany_bundesliga: "GER",
	soccer_italy_serie_a: "ITA",
	soccer_france_ligue_one: "FRA",
	soccer_portugal_primeira_liga: "POR",
	soccer_netherlands_eredivisie: "NED",
	soccer_belgium_first_div: "BEL",
	soccer_sweden_allsvenskan: "SWE",
	soccer_norway_eliteserien: "NOR",
	soccer_turkey_super_league: "TUR",
};

function csvCell(value: string): string {
	return `"${value.replace(/"/g, '""')}"`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function editDistance(first: string, second: string): number {
	const previous = Array.from({ length: second.length + 1 }, (_, index) => index);
	for (let firstIndex = 1; firstIndex <= first.length; firstIndex += 1) {
		let diagonal = previous[0];
		previous[0] = firstIndex;
		for (let secondIndex = 1; secondIndex <= second.length; secondIndex += 1) {
			const above = previous[secondIndex];
			previous[secondIndex] = Math.min(
				previous[secondIndex] + 1,
				previous[secondIndex - 1] + 1,
				diagonal +
					(first[firstIndex - 1] === second[secondIndex - 1] ? 0 : 1),
			);
			diagonal = above;
		}
	}
	return previous[second.length];
}

function getSuggestions(name: string, teams: { teamName: string }[]): string {
	const normalized = normalizeTeamName(name);
	return teams
		.map((team) => {
			const candidate = normalizeTeamName(team.teamName);
			const length = Math.max(normalized.length, candidate.length);
			const similarity =
				length === 0 ? 1 : 1 - editDistance(normalized, candidate) / length;
			return { name: team.teamName, similarity };
		})
		.sort((first, second) => second.similarity - first.similarity)
		.filter((candidate) => candidate.similarity >= 0.55)
		.slice(0, 3)
		.map(
			(candidate) =>
				`${candidate.name} (${Math.round(candidate.similarity * 100)}%)`,
		)
		.join(" | ");
}

async function main() {
	const [teams, cachedLeagues, cachedHistory] = await Promise.all([
		prisma.eloTeam.findMany({
			select: { teamName: true, country: true },
			orderBy: { teamName: "asc" },
		}),
		prisma.oddsApiCache.findMany({
			where: { sportKey: { in: ODDS_LEAGUES.map((league) => league.key) } },
			select: { sportKey: true, events: true },
		}),
		prisma.oddsApiCache.findMany({
			where: { sportKey: { startsWith: "match-history:v2:" } },
			select: { events: true },
		}),
	]);

	const teamsByName = new Map<string, { teamName: string; country: string }[]>();
	for (const team of teams) {
		const key = normalizeTeamName(team.teamName);
		const matches = teamsByName.get(key) ?? [];
		matches.push(team);
		teamsByName.set(key, matches);
	}

	const historyNamesByKey = new Map<string, Set<string>>();
	for (const row of cachedHistory) {
		if (!isRecord(row.events) || !Array.isArray(row.events.matches)) continue;
		for (const match of row.events.matches) {
			if (!isRecord(match)) continue;
			for (const field of ["homeTeam", "awayTeam"]) {
				const name = match[field];
				if (typeof name !== "string" || !name.trim()) continue;
				const key = normalizeTeamName(name);
				const names = historyNamesByKey.get(key) ?? new Set<string>();
				names.add(name.trim());
				historyNamesByKey.set(key, names);
			}
		}
	}

	const rowsByLeague = new Map(
		cachedLeagues.map((league) => [league.sportKey, league.events]),
	);
	const distinctNames = new Set<string>();
	const rows: string[][] = [];

	for (const league of ODDS_LEAGUES) {
		const events = rowsByLeague.get(league.key);
		if (!Array.isArray(events)) continue;

		for (const event of events) {
			if (!event || typeof event !== "object") continue;
			const record = event as Record<string, unknown>;
			for (const field of ["home_team", "away_team"]) {
				const oddsName = record[field];
				if (typeof oddsName !== "string" || !oddsName.trim()) continue;

				const name = oddsName.trim();
				const nameKey = `${league.key}:${normalizeTeamName(name)}`;
				if (distinctNames.has(nameKey)) continue;
				distinctNames.add(nameKey);

				const matches = teamsByName.get(normalizeTeamName(name)) ?? [];
				const historyNames = [
					...(historyNamesByKey.get(normalizeTeamName(name)) ?? []),
				].sort();
				const country = LEAGUE_COUNTRIES[league.key];
				const candidateTeams = country
					? teams.filter((team) => team.country.toUpperCase() === country)
					: teams;
				const status =
					matches.length === 1
						? "associado"
						: matches.length > 1
							? "ambiguo"
							: "sem correspondencia";

				rows.push([
					league.name,
					name,
					status,
					matches.map((team) => team.teamName).join(" | "),
					historyNames.join(" | "),
					matches.length === 1 ? "" : getSuggestions(name, candidateTeams),
				]);
			}
		}
	}

	console.log(
		[
			[
				"liga",
				"nome_nas_odds",
				"estado_elo",
				"equipa_elo_associada",
				"nomes_no_historico",
				"sugestoes_nao_confirmadas",
			]
				.map(csvCell)
				.join(","),
			...rows.map((row) => row.map(csvCell).join(",")),
		].join("\n"),
	);
	console.error(
		`Relatório só de leitura: ${rows.length} nomes distintos; ${rows.filter((row) => row[2] === "sem correspondencia").length} sem Elo. Inclui os nomes encontrados no histórico; sugestões não são associações automáticas.`,
	);
}

main()
	.catch((error: unknown) => {
		console.error(
			"[TEAM NAME REPORT] Falha ao criar relatório:",
			error instanceof Error ? error.message : error,
		);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
