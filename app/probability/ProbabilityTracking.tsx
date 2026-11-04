"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Bucket = {
	label: string;
	settledCount: number;
	correctCount: number;
	pendingCount: number;
	accuracy: number | null;
};

type League = { key: string; name: string };

type TrackingData = {
	buckets: Bucket[];
	leagues: League[];
	teams: string[];
};

const EMPTY_BUCKETS: Bucket[] = [
	{ label: "50–55%", settledCount: 0, correctCount: 0, pendingCount: 0, accuracy: null },
	{ label: "55–60%", settledCount: 0, correctCount: 0, pendingCount: 0, accuracy: null },
	{ label: "60–65%", settledCount: 0, correctCount: 0, pendingCount: 0, accuracy: null },
	{ label: "65–70%", settledCount: 0, correctCount: 0, pendingCount: 0, accuracy: null },
	{ label: "70%+", settledCount: 0, correctCount: 0, pendingCount: 0, accuracy: null },
];

const percentageFormatter = new Intl.NumberFormat("pt-PT", {
	style: "percent",
	maximumFractionDigits: 1,
});
const countFormatter = new Intl.NumberFormat("pt-PT");

function isTrackingData(value: unknown): value is TrackingData {
	if (!value || typeof value !== "object") return false;
	return (
		"buckets" in value &&
		Array.isArray(value.buckets) &&
		"leagues" in value &&
		Array.isArray(value.leagues) &&
		"teams" in value &&
		Array.isArray(value.teams)
	);
}

async function getErrorMessage(response: Response): Promise<string> {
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
		return "Não foi possível carregar as estatísticas de acerto.";
	}
	return "Não foi possível carregar as estatísticas de acerto.";
}

export default function ProbabilityTracking() {
	const [data, setData] = useState<TrackingData | null>(null);
	const [league, setLeague] = useState("");
	const [team, setTeam] = useState("");
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");

	useEffect(() => {
		const controller = new AbortController();
		const params = new URLSearchParams();
		if (league) params.set("league", league);
		if (team) params.set("team", team);

		async function loadData() {
			setLoading(true);
			try {
				const query = params.size > 0 ? `?${params.toString()}` : "";
				const response = await fetch(`/api/probability-tracking${query}`, {
					signal: controller.signal,
				});
				if (!response.ok) throw new Error(await getErrorMessage(response));
				const result: unknown = await response.json();
				if (!isTrackingData(result)) {
					throw new Error("A resposta das estatísticas tem um formato inválido.");
				}
				setData(result);
				setError("");
			} catch (loadError) {
				if (loadError instanceof DOMException && loadError.name === "AbortError") return;
				setError(
					loadError instanceof Error
						? loadError.message
						: "Ocorreu um erro ao carregar as estatísticas de acerto.",
				);
			} finally {
				if (!controller.signal.aborted) setLoading(false);
			}
		}

		void loadData();
		return () => controller.abort();
	}, [league, team]);

	const buckets = data?.buckets ?? EMPTY_BUCKETS;
	const settledTotal = buckets.reduce((total, bucket) => total + bucket.settledCount, 0);
	const correctTotal = buckets.reduce((total, bucket) => total + bucket.correctCount, 0);
	const pendingTotal = buckets.reduce((total, bucket) => total + bucket.pendingCount, 0);

	return (
		<div className="min-h-screen">
			<header className="dashboard-header text-white">
				<div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-6 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:px-10">
					<div className="flex items-center gap-4">
						<div className="brand-mark" aria-hidden="true">VB</div>
						<div>
							<p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-300">
								Quant Lab / 04
							</p>
							<h1 className="text-2xl font-semibold leading-tight sm:text-3xl">
								Taxa de acerto
							</h1>
							<p className="mt-1 text-sm text-emerald-50/70">
								Desempenho das previsões com probabilidade superior a 50%.
							</p>
						</div>
					</div>
					<nav className="flex flex-col gap-3 sm:flex-row">
						<Link
							href="/odds"
							className="inline-flex h-11 items-center justify-center rounded-md border border-white/25 px-4 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
						>
							Filtro de Odds
						</Link>
						<Link
							href="/"
							className="inline-flex h-11 items-center justify-center rounded-md bg-emerald-400 px-4 text-sm font-semibold text-[#10251a] transition-colors hover:bg-emerald-300"
						>
							ValueBet Engine
						</Link>
					</nav>
				</div>
			</header>

			<main className="mx-auto w-full max-w-7xl space-y-6 px-5 pb-12 pt-8 sm:px-8 lg:px-10">
				<section className="rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
					<div className="mb-5">
						<h2 className="text-lg font-semibold">Filtros</h2>
						<p className="mt-1 text-sm text-[var(--muted)]">
							Cada previsão elegível é registada uma única vez, antes do jogo, e comparada com o resultado final.
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<label className="grid gap-1.5 text-sm font-medium">
							Competição
							<select
								value={league}
								onChange={(event) => {
									setLeague(event.target.value);
									setTeam("");
								}}
								className="h-10 rounded-md border border-[var(--line-strong)] bg-white px-3 font-normal"
							>
								<option value="">Todas as competições</option>
								{(data?.leagues ?? []).map((item) => (
									<option key={item.key} value={item.key}>{item.name}</option>
								))}
							</select>
						</label>
						<label className="grid gap-1.5 text-sm font-medium">
							Equipa
							<select
								value={team}
								onChange={(event) => setTeam(event.target.value)}
								className="h-10 rounded-md border border-[var(--line-strong)] bg-white px-3 font-normal"
							>
								<option value="">Todas as equipas</option>
								{(data?.teams ?? []).map((name) => (
									<option key={name} value={name}>{name}</option>
								))}
							</select>
						</label>
					</div>
				</section>

				{error && (
					<p className="rounded-xl border border-rose-200 bg-white p-5 text-sm text-rose-700" role="alert">
						{error}
					</p>
				)}

				<section className="rounded-xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
					<div className="mb-4 flex flex-wrap items-end justify-between gap-2">
						<div>
							<h2 className="text-lg font-semibold">Acerto por intervalo de probabilidade</h2>
							<p className="mt-1 text-sm text-[var(--muted)]">
								{loading
									? "A carregar estatísticas..."
									: `${countFormatter.format(correctTotal)} certos em ${countFormatter.format(settledTotal)} previsões concluídas${pendingTotal > 0 ? ` · ${countFormatter.format(pendingTotal)} pendentes` : ""}`}
							</p>
						</div>
					</div>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
						{buckets.map((bucket) => (
							<div key={bucket.label} className="rounded-lg border border-[var(--line)] p-4">
								<p className="text-sm font-semibold">{bucket.label}</p>
								<p className="mt-2 text-2xl font-semibold tabular-nums">
									{bucket.accuracy === null ? "—" : percentageFormatter.format(bucket.accuracy)}
								</p>
								<p className="mt-1 text-xs text-[var(--muted)]">
									{countFormatter.format(bucket.correctCount)} / {countFormatter.format(bucket.settledCount)} certos
									{bucket.pendingCount > 0 ? ` · ${countFormatter.format(bucket.pendingCount)} pendentes` : ""}
								</p>
							</div>
						))}
					</div>
					{!loading && settledTotal === 0 && pendingTotal === 0 && !error && (
						<p className="mt-4 text-sm text-[var(--muted)]">
							Ainda não há previsões concluídas para estes filtros. As previsões novas começam a ser registadas quando os jogos aparecem no filtro de odds.
						</p>
					)}
					<p className="mt-4 text-xs text-[var(--muted)]">
						As bandas são [50%, 55%), [55%, 60%), [60%, 65%), [65%, 70%) e [70%, 100%].
					</p>
				</section>
			</main>
		</div>
	);
}
