"""
Synthetic fitness user data generator.

Generates realistic user profiles and simulated adherence outcomes
for training the adherence prediction model.
"""

import numpy as np
import pandas as pd
import logging

logger = logging.getLogger(__name__)


class FitnessDataGenerator:
    """Generates synthetic but realistic fitness user data for model training.

    Each user profile includes demographic and behavioral features.
    For every user, multiple candidate goals are generated, and adherence
    outcomes are simulated based on realistic behavioral patterns.
    """

    GOAL_INTENSITIES = [0.20, 0.30, 0.40, 0.50, 0.60, 0.75, 0.90, 1.0]  # kg/week weight-loss targets

    def __init__(self, n_users: int = 800, seed: int = 42):
        """
        Args:
            n_users: Number of synthetic user profiles to generate (>=500).
            seed:    Random seed for reproducibility.
        """
        self.n_users = max(n_users, 500)
        self.seed = seed
        self.rng = np.random.default_rng(seed)
        logger.info("FitnessDataGenerator initialised (n_users=%d, seed=%d)", self.n_users, self.seed)

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def generate(self) -> pd.DataFrame:
        """Generate the full training dataset.

        Returns:
            DataFrame with columns:
                age, bmi, exercise_frequency, available_hours,
                completion_rate, fitness_level, goal_intensity, adhered
        """
        profiles = self._generate_profiles()
        records = self._expand_goals_and_simulate(profiles)
        df = pd.DataFrame(records)
        logger.info(
            "Generated dataset: %d rows, adherence rate %.2f%%",
            len(df),
            df["adhered"].mean() * 100,
        )
        return df

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _generate_profiles(self) -> list[dict]:
        """Create n_users synthetic user profiles with correlated features."""
        rng = self.rng
        n = self.n_users

        ages = rng.integers(18, 66, size=n)

        # BMI: slightly skewed distribution, correlated with age
        base_bmi = rng.normal(loc=26.0, scale=4.0, size=n)
        age_effect = (ages - 30) * 0.05  # older → slightly higher BMI
        bmis = np.clip(base_bmi + age_effect, 18.0, 40.0)

        # Exercise frequency: right-skewed (many people exercise little)
        exercise_freq = np.clip(rng.exponential(scale=2.5, size=n), 0, 7).round(1)

        # Available hours: correlated with exercise frequency
        available_hours = np.clip(
            exercise_freq * 2.0 + rng.normal(3, 2, size=n), 1, 20
        ).round(1)

        # Completion rate (past 4 weeks): higher for frequent exercisers
        base_completion = 0.3 + 0.08 * exercise_freq
        completion_rates = np.clip(
            base_completion + rng.normal(0, 0.15, size=n), 0, 1
        ).round(3)

        # Fitness level 1-5, correlated with exercise frequency & completion
        raw_fitness = 1 + (exercise_freq / 7) * 3 + completion_rates * 1
        fitness_levels = np.clip(raw_fitness + rng.normal(0, 0.5, size=n), 1, 5).round(0).astype(int)

        profiles = []
        for i in range(n):
            profiles.append(
                {
                    "age": int(ages[i]),
                    "bmi": round(float(bmis[i]), 1),
                    "exercise_frequency": float(exercise_freq[i]),
                    "available_hours": float(available_hours[i]),
                    "completion_rate": float(completion_rates[i]),
                    "fitness_level": int(fitness_levels[i]),
                }
            )
        return profiles

    def _expand_goals_and_simulate(self, profiles: list[dict]) -> list[dict]:
        """For each user profile, create one row per candidate goal and
        simulate the adherence outcome."""
        rng = self.rng
        records: list[dict] = []

        for profile in profiles:
            for goal in self.GOAL_INTENSITIES:
                p_adhere = self._adherence_probability(profile, goal)
                adhered = int(rng.random() < p_adhere)
                records.append(
                    {
                        **profile,
                        "goal_intensity": goal,
                        "adhered": adhered,
                    }
                )
        return records

    @staticmethod
    def _adherence_probability(profile: dict, goal_intensity: float) -> float:
        """Compute the *true* adherence probability for a profile/goal pair.

        Uses a logistic (sigmoid) model so the output is a well-calibrated
        probability in (0, 1).

        Behavioural model:
        - Moderate goals (0.25-0.5 kg/week) → highest adherence (~75-85%)
        - Aggressive goals (≥0.75 kg/week) → lower adherence (~50-60%)
        - Higher past completion rate → higher adherence
        - Higher exercise frequency/fitness → moderately higher adherence
        - Very low available hours + high goal → lower adherence
        """
        # ---- Build the logit (log-odds) ----

        # Intercept: average user with moderate goal → ~75-80% adherence
        logit = 1.5

        # Goal intensity effect: moderate quadratic penalty
        # Sweet spot around 0.3 kg/week; penalty for higher goals
        logit -= 2.0 * (goal_intensity - 0.30) ** 2
        # Additional penalty for very aggressive goals
        if goal_intensity >= 0.75:
            logit -= 0.8 * (goal_intensity - 0.75)

        # Completion history — strongest predictor
        logit += 3.5 * (profile["completion_rate"] - 0.5)

        # Exercise frequency — moderate positive effect
        logit += 0.3 * (profile["exercise_frequency"] - 3.0)

        # Available hours vs goal demand
        demand = goal_intensity * 5  # approximate hours needed per week
        capacity_ratio = profile["available_hours"] / max(demand, 0.5)
        logit += 0.4 * (min(capacity_ratio, 3.0) - 1.5)

        # Fitness level
        logit += 0.35 * (profile["fitness_level"] - 3)

        # Age effect (slight inverted-U, peak adherence ~35-45)
        age_centered = (profile["age"] - 40) / 25
        logit -= 0.2 * age_centered ** 2

        # ---- Sigmoid transform ----
        prob = 1.0 / (1.0 + np.exp(-logit))

        # Clamp to [0.05, 0.95] to prevent certainty
        return float(np.clip(prob, 0.05, 0.95))
