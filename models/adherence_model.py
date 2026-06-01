"""
Adherence prediction model.

Wraps a scikit-learn logistic regression pipeline that predicts the
probability a user will adhere to a given fitness goal.
"""

import logging
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import PolynomialFeatures, StandardScaler

logger = logging.getLogger(__name__)

# Features used by the model (order matters for predict_adherence)
FEATURE_COLS = [
    "bmi",
    "exercise_frequency",
    "available_hours",
    "completion_rate",
    "fitness_level",
    "goal_intensity",
]


class AdherenceModel:
    """Logistic-regression model predicting P(adherence | user, goal).

    Internally uses a Pipeline of StandardScaler → PolynomialFeatures(2)
    → LogisticRegression so it can capture the non-linear relationship
    between goal intensity and adherence.
    """

    def __init__(self):
        self.pipeline: Pipeline | None = None
        self._train_stats: dict[str, Any] = {}
        self._is_trained = False

    # ------------------------------------------------------------------
    # Training
    # ------------------------------------------------------------------

    def train(self, data: pd.DataFrame) -> dict[str, Any]:
        """Train the model on the provided dataset.

        Args:
            data: DataFrame produced by FitnessDataGenerator.generate().

        Returns:
            Dict with keys: accuracy, f1, classification_report (str),
            train_size, test_size.
        """
        X = data[FEATURE_COLS].values
        y = data["adhered"].values

        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.20, random_state=42, stratify=y
        )

        self.pipeline = Pipeline(
            [
                ("scaler", StandardScaler()),
                ("poly", PolynomialFeatures(degree=2, interaction_only=False, include_bias=False)),
                ("clf", LogisticRegression(
                    C=10.0,
                    max_iter=2000,
                    solver="lbfgs",
                    random_state=42,
                )),
            ]
        )
        self.pipeline.fit(X_train, y_train)

        y_pred = self.pipeline.predict(X_test)
        acc = accuracy_score(y_test, y_pred)
        f1 = f1_score(y_test, y_pred)
        report = classification_report(y_test, y_pred)

        self._train_stats = {
            "accuracy": round(float(acc), 4),
            "f1": round(float(f1), 4),
            "classification_report": report,
            "train_size": int(len(y_train)),
            "test_size": int(len(y_test)),
            "dataset_size": int(len(data)),
            "feature_names": FEATURE_COLS,
        }
        self._is_trained = True

        logger.info(
            "Model trained — accuracy=%.4f  f1=%.4f  (train=%d, test=%d)",
            acc, f1, len(y_train), len(y_test),
        )
        return self._train_stats

    # ------------------------------------------------------------------
    # Prediction
    # ------------------------------------------------------------------

    def predict_adherence(self, user_profile: dict, goal_intensity: float) -> float:
        """Return P(adherence) for a user profile at the given goal intensity.

        Args:
            user_profile: Dict with keys matching FEATURE_COLS (minus goal_intensity).
            goal_intensity: Target weight-loss rate in kg/week.

        Returns:
            Probability in [0, 1].

        Raises:
            RuntimeError: If the model has not been trained yet.
            KeyError:     If a required feature is missing from user_profile.
        """
        if not self._is_trained:
            raise RuntimeError("Model has not been trained yet. Call train() first.")

        features = np.array(
            [[
                user_profile["bmi"],
                user_profile["exercise_frequency"],
                user_profile["available_hours"],
                user_profile["completion_rate"],
                user_profile["fitness_level"],
                goal_intensity,
            ]]
        )
        prob = self.pipeline.predict_proba(features)[0, 1]
        return float(prob)

    # ------------------------------------------------------------------
    # Inspection
    # ------------------------------------------------------------------

    def get_model_stats(self) -> dict[str, Any]:
        """Return training statistics and feature importance.

        Feature importance is derived from the logistic regression coefficients
        mapped back to the original (pre-polynomial) features by summing the
        absolute contributions of each polynomial term that involves a given
        original feature.
        """
        if not self._is_trained:
            raise RuntimeError("Model has not been trained yet. Call train() first.")

        stats = dict(self._train_stats)

        # Compute approximate feature importance from polynomial coefficients
        try:
            clf: LogisticRegression = self.pipeline.named_steps["clf"]
            poly: PolynomialFeatures = self.pipeline.named_steps["poly"]
            coefs = np.abs(clf.coef_[0])
            poly_feature_names = poly.get_feature_names_out(FEATURE_COLS)

            importance = {f: 0.0 for f in FEATURE_COLS}
            for name, coef in zip(poly_feature_names, coefs):
                for original_feat in FEATURE_COLS:
                    if original_feat in name:
                        importance[original_feat] += coef
                        break  # count once per poly term

            # Normalise to sum to 1
            total = sum(importance.values()) or 1.0
            importance = {k: round(v / total, 4) for k, v in importance.items()}
            stats["feature_importance"] = importance
        except Exception as exc:  # pragma: no cover
            logger.warning("Could not compute feature importance: %s", exc)
            stats["feature_importance"] = {}

        return stats
