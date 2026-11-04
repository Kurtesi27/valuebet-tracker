import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { prisma } from "@/lib/db";

type InitialTeamRating = {
	teamName: string;
	country: string;
	elo: number;
	snapshotDate: Date;
};

function parseInitialRatings(csv: string): InitialTeamRating[] {
	const lines = csv.trim().split(/\r?\n/);
	if (lines.shift() !== "teamName,country,elo,snapshotDate") {
		throw new Error("O cabeçalho de elo_inicial.csv não é válido.");
	}

	const rows = lines.map((line, index) => {
		const match = line.match(/^"((?:[^"]|"")*)",([A-Z]{3}),(\d+),(\d{4}-\d{2}-\d{2})$/);
		if (!match) {
			throw new Error(`Linha ${index + 2} inválida em elo_inicial.csv.`);
		}
		const [, quotedName, country, ratingText, snapshotDateText] = match;
		const teamName = quotedName.replace(/""/g, '"').trim();
		const elo = Number(ratingText);
		const snapshotDate = new Date(`${snapshotDateText}T00:00:00.000Z`);
		if (
			!teamName ||
			!Number.isInteger(elo) ||
			elo < 0 ||
			!Number.isFinite(snapshotDate.getTime())
		) {
			throw new Error(`Dados inválidos na linha ${index + 2} de elo_inicial.csv.`);
		}
		return { teamName, country, elo, snapshotDate };
	});

	if (new Set(rows.map((row) => row.teamName)).size !== rows.length) {
		throw new Error("elo_inicial.csv contém nomes de equipa repetidos.");
	}
	return rows;
}

async function main() {
	const csvPath = resolve(process.cwd(), "elo_inicial.csv");
	const rows = parseInitialRatings(await readFile(csvPath, "utf8"));
	const args = process.argv.slice(2);
	const unknownArgs = args.filter((argument) => argument !== "--apply");
	if (unknownArgs.length > 0) {
		throw new Error(`Argumentos não suportados: ${unknownArgs.join(", ")}.`);
	}
	const shouldApply = args.includes("--apply");
	console.info(`CSV validado: ${rows.length} ratings, snapshot ${rows[0]?.snapshotDate.toISOString().slice(0, 10) ?? "—"}.`);

	if (!shouldApply) {
		console.info("Simulação concluída sem alterações à base de dados. Usa --apply para importar.");
		return;
	}

	console.info("Modo seguro: apenas cria registos em EloTeam; não atualiza nem apaga registos existentes.");
	const existing = await prisma.eloTeam.findMany({
		select: { teamName: true },
	});
	const existingNames = new Set(existing.map((team) => team.teamName));
	const newRows = rows.filter((row) => !existingNames.has(row.teamName));
	const result = await prisma.eloTeam.createMany({
		data: newRows.map((row) => ({
			teamName: row.teamName,
			country: row.country,
			elo: row.elo,
			initialElo: row.elo,
			initialEloAt: row.snapshotDate,
		})),
		skipDuplicates: true,
	});

	console.info(
		`Importação concluída: ${result.count} equipas novas; ${rows.length - result.count} já existiam e foram preservadas.`,
	);
}

main()
	.catch((error: unknown) => {
		console.error(
			"[ELO IMPORT] Falha na importação:",
			error instanceof Error ? error.message : error,
		);
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
