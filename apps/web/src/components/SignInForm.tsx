import { type FormEvent, useState } from "react";

interface SignInFormProps {
	onSignIn: (password: string) => Promise<boolean>;
}

/**
 * Shown when the server needs a session. The rest of the app stays usable:
 * changes are queued locally and sync after signing in.
 */
export function SignInForm({ onSignIn }: SignInFormProps) {
	const [password, setPassword] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState("");

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		setSubmitting(true);
		setError("");
		try {
			if (!(await onSignIn(password))) setError("Incorrect password.");
		} catch {
			setError("Couldn't sign in. Try again.");
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<form
			onSubmit={handleSubmit}
			className="bg-bg-card rounded-xl shadow-sm border border-border-default p-6 space-y-4"
		>
			<div>
				<h2 className="text-lg font-semibold text-text-main">
					Sign in to sync
				</h2>
				<p className="mt-1 text-sm text-text-muted">
					Changes are saved on this device until you sign in.
				</p>
			</div>
			<div>
				<label
					htmlFor="password"
					className="block text-sm font-medium text-text-main mb-1"
				>
					Password
				</label>
				<input
					id="password"
					type="password"
					autoComplete="current-password"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					disabled={submitting}
					required
					className="w-full px-4 py-3 border border-border-default bg-bg-card text-text-main rounded-lg
                     focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
				/>
				{error && (
					<p role="alert" className="mt-1 text-sm text-danger">
						{error}
					</p>
				)}
			</div>
			<button
				type="submit"
				disabled={submitting || !password}
				className="w-full py-3 px-4 bg-primary text-white font-medium rounded-lg
                   hover:bg-primary-hover
                   focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2
                   disabled:opacity-50 disabled:cursor-not-allowed
                   transition-colors"
			>
				{submitting ? "Signing in..." : "Sign in"}
			</button>
		</form>
	);
}
