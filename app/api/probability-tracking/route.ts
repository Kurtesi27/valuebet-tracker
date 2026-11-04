import { NextResponse } from "next/server";
import { getCachedOdds } from "@/lib/services/oddsApiCache";
import {
	getProbabilityTrackingData,
	recordEligibleForecasts,
} from "@/lib/services/probabilityTracking";
import { isOddsLeagueKey } from "@/lib/odds-leagues";

export async function GET(request: Request) {
	try {
		const params = new URL(request.url).searchParams;
		const leagueKey = params.get("league") ?? undefined;
		const team = params.get("team")?.trim() || undefined;
		if (leagueKey && !isOddsLeagueKey(leagueKey)) {
			return NextResponse.json(
				{ error: "A competição selecionada não é válida." },
				{ status: 400 },
			);
		}
		if (team && team.length > 160) {
			return NextResponse.json(
				{ error: "O nome da equipa selecionada é demasiado longo." },
				{ status: 400 },
			);
		}
		return NextResponse.json(
			await getProbabilityTrackingData({ leagueKey, team }),
		);
	} catch (error) {
		console.error("[PROBABILITY TRACKING] Falha ao consultar estatísticas:", error);
		return NextResponse.json(
			{ error: "Não foi possível carregar as estatísticas de acerto." },
			{ status: 500 },
		);
	}
}

export async function POST(request: Request) {
	let body: unknown;
	try {
		body = await request.json();
	} catch (error) {
		console.warn("[PROBABILITY TRACKING] JSON inválido:", error);
		return NextResponse.json(
			{ error: "O pedido de registo não contém JSON válido." },
			{ status: 400 },
		);
	}

	if (
		typeof body !== "object" ||
		body === null ||
		!("fixtureIds" in body) ||
		!Array.isArray(body.fixtureIds) ||
		body.fixtureIds.length === 0 ||
		body.fixtureIds.length > 50 ||
		!body.fixtureIds.every(
			(id: unknown) => typeof id === "string" && id.length > 0 && id.length <= 300,
		)
	) {
		return NextResponse.json(
			{ error: "A lista de jogos para registo é inválida." },
			{ status: 400 },
		);
	}

	try {
		const fixtureIds = body.fixtureIds.filter(
			(id): id is string => typeof id === "string",
		);
		const ids = new Set(fixtureIds);
		const snapshot = await getCachedOdds();
		const fixtures = snapshot.fixtures.filter((fixture) => ids.has(fixture.id));
		const recordedCount = await recordEligibleForecasts(fixtures);
		return NextResponse.json({ recordedCount });
	} catch (error) {
		console.error("[PROBABILITY TRACKING] Falha ao registar previsões:", error);
		return NextResponse.json(
			{ error: "Não foi possível registar as previsões elegíveis." },
			{ status: 500 },
		);
	}
}
