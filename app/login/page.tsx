"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function AdminLoginPage() {
	const router = useRouter();
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [submitting, setSubmitting] = useState(false);

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setSubmitting(true);
		setError("");
		try {
			const response = await fetch("/api/admin/session", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ password }),
			});
			const result: unknown = await response.json();
			if (!response.ok) {
				throw new Error(
					result &&
						typeof result === "object" &&
						"error" in result &&
						typeof result.error === "string"
						? result.error
						: "Não foi possível iniciar sessão.",
				);
			}
			router.replace("/bankroll");
		} catch (loginError) {
			setError(
				loginError instanceof Error
					? loginError.message
					: "Ocorreu um erro ao iniciar sessão.",
			);
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<main className="flex min-h-screen items-center justify-center bg-[var(--surface-muted)] px-5 py-12">
			<section className="w-full max-w-md rounded-xl border border-[var(--line)] bg-white p-6 shadow-sm sm:p-8">
				<p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--accent-strong)]">
					ValueBet Tracker
				</p>
				<h1 className="mt-2 text-2xl font-semibold">Acesso de administrador</h1>
				<p className="mt-2 text-sm text-[var(--muted)]">
					Inicia sessão para registar, editar ou apagar apostas. A banca pode ser
					consultada publicamente.
				</p>
				<form onSubmit={handleSubmit} className="mt-6 grid gap-4">
					<label className="grid gap-1.5 text-sm font-medium">
						Palavra-passe
						<input
							type="password"
							required
							autoComplete="current-password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							className="h-11 rounded-md border border-[var(--line-strong)] px-3 outline-none focus:border-[var(--accent-strong)] focus:ring-2 focus:ring-emerald-100"
						/>
					</label>
					{error && (
						<p role="alert" className="text-sm text-rose-700">
							{error}
						</p>
					)}
					<button
						type="submit"
						disabled={submitting}
						className="h-11 rounded-md bg-[var(--dark-panel)] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
					>
						{submitting ? "A iniciar sessão..." : "Iniciar sessão"}
					</button>
				</form>
				<Link
					href="/bankroll"
					className="mt-5 inline-block text-sm font-medium text-[var(--accent-strong)] hover:underline"
				>
					Voltar à banca pública
				</Link>
			</section>
		</main>
	);
}
