"""
Flask application for the Personalized Fitness Target Recommendation System.

Serves the frontend, exposes JSON API endpoints for recommendations,
simulation, and model statistics.
"""

import logging
import os
import traceback

from flask import Flask, jsonify, render_template, request
from flask_cors import CORS

from models.adherence_model import AdherenceModel
from models.data_generator import FitnessDataGenerator
from models.optimizer import GoalOptimizer

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Flask app
# ---------------------------------------------------------------------------
app = Flask(
    __name__,
    template_folder="templates",
    static_folder="static",
)
CORS(app)

# ---------------------------------------------------------------------------
# Global ML state (initialised once at startup)
# ---------------------------------------------------------------------------
_model: AdherenceModel | None = None
_optimizer: GoalOptimizer | None = None
_model_stats: dict = {}
_adherence_curves: dict = {}


def _init_ml_pipeline() -> None:
    """Generate data → train model → pre-compute adherence curves."""
    global _model, _optimizer, _model_stats, _adherence_curves

    logger.info("=== Initialising ML pipeline ===")

    # 1. Generate synthetic data
    gen = FitnessDataGenerator(n_users=800, seed=42)
    data = gen.generate()
    logger.info("Dataset shape: %s", data.shape)

    # 2. Train adherence model
    _model = AdherenceModel()
    _model_stats = _model.train(data)
    logger.info("Model accuracy: %.4f", _model_stats["accuracy"])

    # 3. Create optimiser and pre-compute adherence curves
    _optimizer = GoalOptimizer(_model)
    sim = _optimizer.simulate_cohort(n_users=300)
    _adherence_curves = sim["weekly_curves"]
    _adherence_curves["summary"] = sim["summary"]

    logger.info("=== ML pipeline ready ===")


# ---------------------------------------------------------------------------
# Routes — Frontend
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    """Serve the main dashboard page."""
    return render_template("index.html")


# ---------------------------------------------------------------------------
# Routes — API
# ---------------------------------------------------------------------------

@app.route("/api/recommend", methods=["POST"])
def api_recommend():
    """Accept a user profile and return an optimised recommendation.

    Request JSON:
        {
            "bmi": 28.5,
            "exercise_frequency": 3.0,
            "available_hours": 8.0,
            "completion_rate": 0.65,
            "fitness_level": 3
        }

    Response JSON:
        { "status": "success", "recommendation": { ... } }
    """
    try:
        body = request.get_json(force=True)
        if body is None:
            return jsonify({"status": "error", "message": "Request body must be JSON"}), 400

        required = ["bmi", "exercise_frequency", "available_hours", "completion_rate", "fitness_level"]
        missing = [f for f in required if f not in body]
        if missing:
            return jsonify({
                "status": "error",
                "message": f"Missing required fields: {', '.join(missing)}",
            }), 400

        user_profile = {
            "age": int(body.get("age", 30)),
            "bmi": float(body["bmi"]),
            "exercise_frequency": float(body["exercise_frequency"]),
            "available_hours": float(body["available_hours"]),
            "completion_rate": float(body["completion_rate"]),
            "fitness_level": int(body["fitness_level"]),
        }

        recommendation = _optimizer.optimize_goal(user_profile)
        return jsonify({"status": "success", "recommendation": recommendation})

    except (ValueError, TypeError) as exc:
        logger.warning("Bad request to /api/recommend: %s", exc)
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        logger.error("Internal error in /api/recommend:\n%s", traceback.format_exc())
        return jsonify({"status": "error", "message": "Internal server error"}), 500


@app.route("/api/simulate", methods=["POST"])
def api_simulate():
    """Run a cohort simulation comparing optimised vs standard goals.

    Request JSON (optional):
        { "n_users": 200 }

    Response JSON:
        { "status": "success", "simulation": { ... } }
    """
    try:
        body = request.get_json(silent=True) or {}
        n_users = int(body.get("n_users", 200))
        n_users = max(10, min(n_users, 1000))  # clamp to [10, 1000]

        simulation = _optimizer.simulate_cohort(n_users=n_users)
        return jsonify({"status": "success", "simulation": simulation})

    except (ValueError, TypeError) as exc:
        logger.warning("Bad request to /api/simulate: %s", exc)
        return jsonify({"status": "error", "message": str(exc)}), 400
    except Exception as exc:
        logger.error("Internal error in /api/simulate:\n%s", traceback.format_exc())
        return jsonify({"status": "error", "message": "Internal server error"}), 500


@app.route("/api/adherence-curve", methods=["GET"])
def api_adherence_curve():
    """Return pre-computed 8-week adherence curves.

    Response JSON:
        {
            "status": "success",
            "curves": {
                "weeks": [1, 2, ..., 8],
                "optimized": [...],
                "standard": [...],
                "summary": { ... }
            }
        }
    """
    return jsonify({"status": "success", "curves": _adherence_curves})


@app.route("/api/stats", methods=["GET"])
def api_stats():
    """Return model accuracy, dataset size, and feature importance.

    Response JSON:
        {
            "status": "success",
            "stats": {
                "accuracy": 0.82,
                "f1": ...,
                "dataset_size": ...,
                "feature_importance": { ... }
            }
        }
    """
    stats = _model.get_model_stats()
    # Remove the long classification_report string for the API
    api_stats = {k: v for k, v in stats.items() if k != "classification_report"}
    return jsonify({"status": "success", "stats": api_stats})


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    _init_ml_pipeline()
    port = int(os.environ.get("PORT", 5000))
    logger.info("Starting Flask server on port %d", port)
    app.run(host="0.0.0.0", port=port, debug=False)
