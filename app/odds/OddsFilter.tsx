"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ODDS_LEAGUES, type OddsLeagueKey } from "@/lib/odds-leagues";

type Outcome = "home" | "draw" | "away";

type Confidence = {
	probabilities: Record<Outcome, number>;
	source: "market" | "elo" | "hybrid";
	historyMatches: number;
	homeTeamMatches: number;
	awayTeamMatches: number;
	historySource: string | null;
	homeElo: number | null;
	awayElo: number | null;
	homeForm: ("V" | "E" | "D")[];
	awayForm: ("V" | "E" | "D")[];
	homeOpponentEloAverage: number | null;
	awayOpponentEloAverage: number | null;
	homeOpponentEloCount: number;
	awayOpponentEloCount: number;
};

type Fixture = {
	id: string;
	leagueKey: OddsLeagueKey;
	league: string;
	startsAt: string;
	homeTeam: string;
	awayTeam: string;
	confidence: Confidence | null;
	bookmakers: {
		key: string;
		name: string;
		home: number;
		draw: number;
		away: number;
	}[];
};

type CacheSnapshot = {
	fixtures: Fixture[];
	leagues: {
		key: OddsLeagueKey;
		name: string;
		fetchedAt: string | null;
		eventCount: number;
		historyFetchedAt: string | null;
		historyMatchCount: number;
		historySource: string | null;
	}[];
};

type MarketQuote = {
	odd: number;
	bookmaker: string;
};

type Candidate = {
	fixture: Fixture;
	markets: Record<Outcome, MarketQuote | null>;
};

const OUTCOMES: { value: Outcome; label: string }[] = [
	{ value: "home", label: "Vitória casa" },
	{ value: "draw", label: "Empate" },
	{ value: "away", label: "Vitória fora" },
];

const dateFormatter = new Intl.DateTimeFormat("pt-PT", {
	dateStyle: "medium",
	timeStyle: "short",
});
function toDateInputValue(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

function addDaysToDateInput(value: string, days: number): string {
	const date = new Date(`${value}T12:00:00`);
	date.setDate(date.getDate() + days);
	return toDateInputValue(date);
}

function getLocalDate(value: string): string {
	const date = new Date(value);
	return toDateInputValue(date);
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const oddFormatter = new Intl.NumberFormat("pt-PT", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});
const percentageFormatter = new Intl.NumberFormat("pt-PT", {
	style: "percent",
	maximumFractionDigits: 1,
});
const eloFormatter = new Intl.NumberFormat("pt-PT", {
	minimumFractionDigits: 0,
	maximumFractionDigits: 1,
});
const formLabels: Record<"V" | "E" | "D", string> = {
	V: "Vitória",
	E: "Empate",
	D: "Derrota",
};
const formStyles: Record<"V" | "E" | "D", string> = {
	V: "bg-emerald-100 text-emerald-800",
	E: "bg-amber-100 text-amber-800",
	D: "bg-rose-100 text-rose-800",
};

function TeamRecentStats({
	name,
	elo,
	form,
	opponentAverage,
	opponentCount,
	alignRight = false,
}: {
	name: string;
	elo: number | null | undefined;
	form: ("V" | "E" | "D")[];
	opponentAverage: number | null;
	opponentCount: number;
	alignRight?: boolean;
}) {
	return (
		<div className={alignRight ? "min-w-0 text-right" : "min-w-0"}>
			<p className="text-xs text-[var(--muted)]">
				Elo {elo === null || elo === undefined ? "—" : eloFormatter.format(elo)}
			</p>
			<h3 className="truncate text-base font-semibold sm:text-lg">{name}</h3>
			<div
				className={`mt-1 flex min-h-6 flex-wrap gap-1 ${alignRight ? "justify-end" : ""}`}
				aria-label={`Forma recente de ${name}`}
			>
				{form.length > 0 ? form.map((result, index) => (
					<span
						key={`${result}-${index}`}
						title={formLabels[result]}
						className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${formStyles[result]}`}
					>
						{result}
					</span>
				)) : (
					<span className="text-xs text-[var(--muted)]">Forma indisponível</span>
				)}
			</div>
			<p className="mt-1 text-xs text-[var(--muted)]">
				Média Elo adversários ({opponentCount}/5):{" "}
				{opponentAverage === null ? "—" : eloFormatter.format(opponentAverage)}
			</p>
		</div>
	);
}

function isCacheSnapshot(value: unknown): value is CacheSnapshot {
	if (!value || typeof value !== "object") return false;
	return (
		"fixtures" in value &&
		Array.isArray(value.fixtures) &&
		"leagues" in value &&
		Array.isArray(value.leagues)
	);
}

async function getErrorMessage(response: Response, fallback: string): Promise<string> {
	try {
		const result: unknown = await response.json();
		if (
			result &&
			typeof result === "object" &&
			"error" in result &&
			typeof result.error === "string"
		) {
			return result.error;
		}
	} catch {
		return fallback;
	}
	return fallback;
}

export default function OddsFilter() {
	const [snapshot, setSnapshot] = useState<CacheSnapshot | null>(null);
	const [selectedLeagues, setSelectedLeagues] = useState<OddsLeagueKey[]>(
		ODDS_LEAGUES.map((league) => league.key),
	);
	const [startDate, setStartDate] = useState("");
	const [endDate, setEndDate] = useState("");
	const [resultLimit, setResultLimit] = useState("5");
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const [pageError, setPageError] = useState("");
	const [refreshMessage, setRefreshMessage] = useState("");
	const [refreshError, setRefreshError] = useState("");
	const [trackingError, setTrackingError] = useState("");
	const [currentTime, setCurrentTime] = useState(0);

	useEffect(() => {
		const controller = new AbortController();
		async function loadCache() {
			try {
				const response = await fetch("/api/odds", { signal: controller.signal });
				if (!response.ok) {
					throw new Error(
						await getErrorMessage(response, "Não foi possível carregar o cache de odds."),
					);
				}
				const result: unknown = await response.json();
				if (!isCacheSnapshot(result)) {
					throw new Error("A resposta do cache veio num formato inválido.");
				}
				setCurrentTime(Date.now());
				setSnapshot(result);
				setPageError("");
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") return;
				setPageError(
					error instanceof Error
						? error.message
						: "Ocorreu um erro ao carregar o cache de odds.",
				);
			} finally {
				if (!controller.signal.aborted) setLoading(false);
			}
		}
		void loadCache();
		return () => controller.abort();
	}, []);

	useEffect(() => {
		const dateInitialization = window.setTimeout(() => {
			const today = toDateInputValue(new Date());
			setStartDate(today);
			setEndDate(addDaysToDateInput(today, 7));
		}, 0);
		const interval = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
		return () => {
			window.clearTimeout(dateInitialization);
			window.clearInterval(interval);
		};
	}, []);

	const numericLimit = Number(resultLimit);
	const validFilters =
		Boolean(startDate) &&
		Boolean(endDate) &&
		startDate <= endDate &&
		Number.isInteger(numericLimit) &&
		numericLimit > 0 &&
		numericLimit <= 50;

	const candidates = useMemo(() => {
		if (!snapshot || !validFilters) return [];
		const matches: Candidate[] = [];

		for (const fixture of snapshot.fixtures) {
			const leagueCache = snapshot.leagues.find(
				(league) => league.key === fixture.leagueKey,
			);
			if (
				!selectedLeagues.includes(fixture.leagueKey) ||
				!leagueCache?.fetchedAt ||
				currentTime - new Date(leagueCache.fetchedAt).getTime() >= CACHE_TTL_MS ||
				new Date(fixture.startsAt).getTime() <= currentTime ||
				getLocalDate(fixture.startsAt) < startDate ||
				getLocalDate(fixture.startsAt) > endDate
			) {
				continue;
			}
			const markets = Object.fromEntries(OUTCOMES.map(({ value }) => {
				const available = fixture.bookmakers.flatMap((bookmaker) => {
					const price = bookmaker[value];
					return Number.isFinite(price) && price > 1
						? [{ price, name: bookmaker.name }]
						: [];
				});
				if (available.length === 0) return [value, null];
				const odd =
					available.reduce((total, entry) => total + entry.price, 0) /
					available.length;
				return [value, {
					odd,
					bookmaker: `Média de ${available.length} casas`,
				}];
			})) as Record<Outcome, MarketQuote | null>;
			matches.push({ fixture, markets });
		}

		return matches
			.sort(
				(first, second) =>
					first.fixture.startsAt.localeCompare(second.fixture.startsAt),
			)
			.slice(0, numericLimit);
	}, [
		startDate,
		endDate,
		numericLimit,
		selectedLeagues,
		snapshot,
		validFilters,
		currentTime,
	]);

	const visibleFixtureIds = candidates
		.map((candidate) => candidate.fixture.id)
		.join("\n");
	const visibleForecastSignature = candidates
		.map(({ fixture }) => {
			const probabilities = fixture.confidence?.probabilities;
			return [
				fixture.id,
				fixture.confidence?.source ?? "unavailable",
				probabilities?.home ?? "",
				probabilities?.draw ?? "",
				probabilities?.away ?? "",
			].join(":");
		})
		.join("\n");

	useEffect(() => {
		if (loading || pageError || !visibleFixtureIds) return;
		const controller = new AbortController();
		async function recordForecasts() {
			try {
				const response = await fetch("/api/probability-tracking", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ fixtureIds: visibleFixtureIds.split("\n") }),
					signal: controller.signal,
				});
				if (!response.ok) {
					throw new Error(
						await getErrorMessage(response, "Não foi possível registar as previsões elegíveis."),
					);
				}
				setTrackingError("");
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") return;
				setTrackingError(
					error instanceof Error
						? error.message
						: "Ocorreu um erro ao registar as previsões.",
				);
			}
		}
		void recordForecasts();
		return () => controller.abort();
	}, [loading, pageError, visibleFixtureIds, visibleForecastSignature]);

	async function handleRefresh() {
		if (selectedLeagues.length === 0) {
			setRefreshError("Selecione pelo menos uma liga para atualizar.");
			setRefreshMessage("");
			return;
		}

		setRefreshing(true);
		setRefreshError("");
		setRefreshMessage("");
		try {
			const response = await fetch("/api/odds", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ leagues: selectedLeagues }),
			});
			const result: unknown = await response.json();
			if (
				result &&
				typeof result === "object" &&
				"snapshot" in result &&
				isCacheSnapshot(result.snapshot)
			) {
				setCurrentTime(Date.now());
				setSnapshot(result.snapshot);
				const errors =
					"errors" in result && Array.isArray(result.errors)
						? result.errors.filter(
								(message): message is string => typeof message === "string",
							)
						: [];
				const refreshedCount =
					"refreshedCount" in result &&
					typeof result.refreshedCount === "number"
						? result.refreshedCount
						: 0;
				const historyRefreshedCount =
					"historyRefreshedCount" in result &&
					typeof result.historyRefreshedCount === "number"
						? result.historyRefreshedCount
						: 0;
				if (errors.length > 0) {
					setRefreshError(errors.join(" "));
					if (response.ok) {
						setRefreshMessage(
							refreshedCount > 0 || historyRefreshedCount > 0
								? "Alguns dados foram atualizados; outras fontes/ligas falharam. A confiança pode usar apenas o mercado."
								: "Os dados em cache foram mantidos; a atualização falhou.",
						);
					}
				} else if (!response.ok) {
					setRefreshError(
						await getErrorMessage(response, "Não foi possível atualizar as odds."),
					);
				} else if (refreshedCount === 0 && historyRefreshedCount === 0) {
					setRefreshMessage(
						"Os caches selecionados ainda estão atualizados; não foi feito novo pedido às APIs.",
					);
				} else {
					setRefreshMessage(
						`${refreshedCount} ${refreshedCount === 1 ? "liga de odds atualizada" : "ligas de odds atualizadas"} e ${historyRefreshedCount} ${historyRefreshedCount === 1 ? "histórico" : "históricos"} de resultados atualizados.`,
					);
				}
			} else if (!response.ok) {
				throw new Error(
					await getErrorMessage(response, "Não foi possível atualizar as odds."),
				);
			} else {
				throw new Error("A resposta da atualização veio num formato inválido.");
			}
		} catch (error) {
			setRefreshError(
				error instanceof Error
					? error.message
					: "Ocorreu um erro ao atualizar as odds.",
			);
		} finally {
			setRefreshing(false);
		}
	}

	function toggleLeague(leagueKey: OddsLeagueKey) {
		setSelectedLeagues((current) =>
			current.includes(leagueKey)
				? current.filter((key) => key !== leagueKey)
				: [...current, leagueKey],
		);
	}

	const lastUpdated = snapshot?.leagues.reduce<string | null>((latest, league) => {
		if (!league.fetchedAt) return latest;
		return !latest || league.fetchedAt > latest ? league.fetchedAt : latest;
	}, null);
	const selectedLeagueCache = (snapshot?.leagues ?? []).filter((league) =>
		selectedLeagues.includes(league.key),
	);
	const hasFreshSelectedCache = selectedLeagueCache.some(
		(league) =>
			league.fetchedAt &&
			currentTime - new Date(league.fetchedAt).getTime() < CACHE_TTL_MS,
	);
	const hasFreshSelectedEvents = selectedLeagueCache.some(
		(league) =>
			league.eventCount > 0 &&
			league.fetchedAt &&
			currentTime - new Date(league.fetchedAt).getTime() < CACHE_TTL_MS,
	);

	return (
		<div className="min-h-screen">
			<header className="dashboard-header text-white">
				<div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-6 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:px-10">
					<div className="flex items-center gap-4">
						<div className="brand-mark" aria-hidden="true">VB</div>
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-300">
								Quant Lab / 03
							</p>
							<h1 className="text-2xl font-semibold leading-tight sm:text-3xl">
								Filtro de Odds
							</h1>
							<p className="mt-1 text-sm text-emerald-50/70">
								Encontre jogos 1X2 por data e compare as odds de cada resultado.
							</p>
						</div>
					</div>
					<div className="flex flex-col gap-3 sm:flex-row">
						<Link
							href="/"
							className="inline-flex h-11 items-center justify-center rounded-md border border-white/25 px-4 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
						>
							ValueBet Engine
						</Link>
						<Link
							href="/probability"
							className="inline-flex h-11 items-center justify-center rounded-md border border-white/25 px-4 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
						>
							Taxa de acerto
						</Link>
						<Link
							href="/bankroll"
							className="inline-flex h-11 items-center justify-center rounded-md bg-emerald-400 px-4 text-sm font-semibold text-[#10251a] transition-colors hover:bg-emerald-300"
						>
							Banca &amp; Apostas
						</Link>
					</div>
				</div>
			</header>

			<main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-5 pb-12 pt-8 sm:px-8 lg:px-10">
				<section className="rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
					<div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div>
							<h2 className="text-lg font-semibold">Critérios de pesquisa</h2>
							<p className="mt-1 text-sm text-[var(--muted)]">
									Alterar filtros não consulta a API. A confiança combina o mercado com os últimos 10 jogos disponíveis de cada equipa nas competições cobertas, ponderados pelo torneio atual; sem 10 jogos por equipa, fica só pelo mercado. Não garante greens nem inclui lesões ou alinhamentos.
							</p>
						</div>
						<button
							type="button"
							onClick={handleRefresh}
							disabled={refreshing || loading}
							className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-600 disabled:cursor-wait disabled:opacity-60"
						>
							{refreshing ? "A atualizar..." : "Atualizar odds e confiança"}
						</button>
					</div>

					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						<label className="grid gap-1.5 text-sm font-medium">
							Data inicial
							<input
								type="date"
								value={startDate}
								onChange={(event) => setStartDate(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Data final
							<input
								type="date"
								min={startDate}
								value={endDate}
								onChange={(event) => setEndDate(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Número de jogos
							<input
								type="number"
								min="1"
								max="50"
								step="1"
								value={resultLimit}
								onChange={(event) => setResultLimit(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] px-3 font-normal"
							/>
						</label>
					</div>
					<p className="mt-3 text-xs text-[var(--muted)]">
						As odds apresentadas são a média das casas disponíveis na API.
					</p>

					<div className="mt-4">
						<fieldset className="grid gap-2">
							<legend className="mb-1 text-sm font-medium">
								Ligas ({selectedLeagues.length}/{ODDS_LEAGUES.length})
							</legend>
							<div className="mb-1 flex gap-2">
								<button
									type="button"
									onClick={() => setSelectedLeagues(ODDS_LEAGUES.map((league) => league.key))}
									className="text-xs font-semibold text-[var(--accent-strong)] hover:underline"
								>
									Selecionar todas
								</button>
								<button
									type="button"
									onClick={() => setSelectedLeagues([])}
									className="text-xs font-semibold text-[var(--accent-strong)] hover:underline"
								>
									Limpar seleção
								</button>
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{ODDS_LEAGUES.map((league) => (
									<label key={league.key} className="flex items-start gap-2 text-sm">
										<input
											type="checkbox"
											checked={selectedLeagues.includes(league.key)}
											onChange={() => toggleLeague(league.key)}
											className="mt-0.5 accent-[var(--accent-strong)]"
										/>
										<span className="flex flex-wrap gap-x-1">
											<span>{league.name}</span>
											<span className="text-xs text-[var(--muted)]">
												{(() => {
													const cached = snapshot?.leagues.find(
														(item) => item.key === league.key,
													);
													if (!cached?.fetchedAt) {
														return `· sem cache · ${cached?.historyMatchCount ?? 0} resultados`;
													}
													const isFresh =
														currentTime - new Date(cached.fetchedAt).getTime() <
														CACHE_TTL_MS;
													const historyInfo = cached.historyMatchCount
														? ` · ${cached.historyMatchCount} resultados (${cached.historySource})`
														: " · sem resultados";
													return `· ${cached.eventCount} jogos${isFresh ? "" : " · cache expirado"}${historyInfo}`;
												})()}
											</span>
										</span>
									</label>
								))}
							</div>
						</fieldset>
					</div>

					{!validFilters && (
						<p className="mt-4 text-sm text-rose-700" role="alert">
							Indique um intervalo de datas válido e um número de jogos entre 1 e 50.
						</p>
					)}
					{pageError && <p className="mt-4 text-sm text-rose-700" role="alert">{pageError}</p>}
					{refreshError && <p className="mt-4 text-sm text-rose-700" role="alert">{refreshError}</p>}
					{trackingError && <p className="mt-4 text-sm text-rose-700" role="alert">{trackingError}</p>}
					{refreshMessage && <p className="mt-4 text-sm text-[var(--accent-strong)]" role="status">{refreshMessage}</p>}
					{lastUpdated && (
						<p className="mt-3 text-xs text-[var(--muted)]">
							Cache mais recente: {dateFormatter.format(new Date(lastUpdated))}. Cada atualização consulta apenas as ligas selecionadas cujo cache tenha mais de 30 minutos.
						</p>
					)}
				</section>

				<section className="space-y-4">
					<div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--line)] pb-3">
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--accent-strong)]">
								Mercado h2h / 1X2
							</p>
							<h2 className="mt-1 text-xl font-semibold">Jogos no período selecionado</h2>
						</div>
						<p className="text-sm text-[var(--muted)]">
							{candidates.length} {candidates.length === 1 ? "jogo encontrado" : "jogos encontrados"}
						</p>
					</div>

					{loading ? (
						<p className="rounded-xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--muted)]">
							A carregar odds guardadas...
						</p>
					) : pageError ? null : candidates.length === 0 ? (
						<div className="rounded-xl border border-[var(--line)] bg-white p-6 text-sm text-[var(--muted)]">
							{selectedLeagues.length === 0
								? "Selecione pelo menos uma liga para pesquisar."
							: !hasFreshSelectedCache
								? "Não há cache recente para as ligas selecionadas. Clique em “Atualizar odds selecionadas” para carregar dados atualizados."
								: !hasFreshSelectedEvents
											? "A API não devolveu jogos nas ligas com cache recente. Pode atualizar novamente quando o cache de 30 minutos expirar."
											: "Não há jogos futuros neste período. Ajuste as datas ou atualize as ligas selecionadas."}
						</div>
					) : (
						<div className="grid gap-4">
							{candidates.map((candidate) => (
								<article
									key={candidate.fixture.id}
									className="match-card rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm"
								>
									<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
										<div className="min-w-0 flex-1">
											<p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--accent-strong)]">
												{candidate.fixture.league}
											</p>
											<div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3">
												<TeamRecentStats
													name={candidate.fixture.homeTeam}
													elo={candidate.fixture.confidence?.homeElo}
													form={candidate.fixture.confidence?.homeForm ?? []}
													opponentAverage={
														candidate.fixture.confidence?.homeOpponentEloAverage ?? null
													}
													opponentCount={
														candidate.fixture.confidence?.homeOpponentEloCount ?? 0
													}
												/>
												<span className="pt-5 text-sm text-[var(--muted)]">vs</span>
												<TeamRecentStats
													name={candidate.fixture.awayTeam}
													elo={candidate.fixture.confidence?.awayElo}
													form={candidate.fixture.confidence?.awayForm ?? []}
													opponentAverage={
														candidate.fixture.confidence?.awayOpponentEloAverage ?? null
													}
													opponentCount={
														candidate.fixture.confidence?.awayOpponentEloCount ?? 0
													}
													alignRight
												/>
											</div>
											<p className="mt-2 text-sm text-[var(--muted)]">
												{dateFormatter.format(new Date(candidate.fixture.startsAt))}
											</p>
										</div>
									</div>
									<div className="mt-5 grid gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-3">
										{OUTCOMES.map((item) => {
											const quote = candidate.markets[item.value];
											const probability =
												candidate.fixture.confidence?.probabilities[item.value];
											return (
												<div
													key={item.value}
													className="rounded-lg border border-[var(--line)] p-3"
												>
													<p className="text-xs text-[var(--muted)]">{item.label}</p>
													<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
														{quote ? oddFormatter.format(quote.odd) : "—"}
													</p>
													<p className="text-xs text-[var(--muted)]">
														Probabilidade: {probability === undefined
															? "—"
															: percentageFormatter.format(probability)}
													</p>
													<p className="mt-1 text-xs text-[var(--muted)]">
														{quote?.bookmaker ?? "Sem odds disponíveis"}
													</p>
												</div>
											);
										})}
									</div>
									<p className="mt-3 text-xs text-[var(--muted)]">
										{candidate.fixture.confidence?.source === "hybrid"
											? `Probabilidades: mercado + Elo/forma · ${candidate.fixture.confidence.historySource ?? "resultados"}`
											: candidate.fixture.confidence?.source === "elo"
												? "Probabilidades: mercado + Elo atual"
												: candidate.fixture.confidence
													? "Probabilidades: mercado"
													: "Probabilidades estimadas indisponíveis"}
									</p>
								</article>
							))}
						</div>
					)}
				</section>
			</main>
		</div>
	);
}
