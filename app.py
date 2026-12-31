
import os
import re
import json
import time
import logging
import sqlite3

from functools import wraps

from flask import (
    Flask,
    render_template,
    request,
    jsonify,
    redirect,
    url_for,
    session,
    flash
)

from dotenv import load_dotenv
from werkzeug.security import (
    generate_password_hash,
    check_password_hash
)

from adaption import Adaption


# ==================================================
# 1. CONFIGURATION
# ==================================================

load_dotenv()

app = Flask(__name__)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s"
)

app.secret_key = os.getenv("FLASK_SECRET_KEY")

if not app.secret_key:
    raise ValueError("FLASK_SECRET_KEY missing in environment.")

app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=(
        os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true"
    )
)

API_KEY = os.getenv("ADAPTION_API_KEY")

if not API_KEY:
    raise ValueError("ADAPTION_API_KEY missing in environment.")

MODEL_NAME = os.getenv(
    "ADAPTION_MODEL",
    "qwen3.5-397b"
)

# Single controlled API request.
# SDK automatic retries are disabled to avoid long compounded retries.
client = Adaption(
    api_key=API_KEY,
    timeout=150.0,
    max_retries=0
)

MAX_REQUEST_LENGTH = 10000

DATABASE = os.path.join(
    app.instance_path,
    "briefready.db"
)

os.makedirs(app.instance_path, exist_ok=True)


# ==================================================
# 2. DATABASE
# ==================================================

def get_db():

    conn = sqlite3.connect(
        DATABASE,
        timeout=30
    )

    conn.row_factory = sqlite3.Row

    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")

    return conn


def init_db():

    conn = get_db()

    try:

        conn.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS analyses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                project_name TEXT NOT NULL,
                user_request TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            )
        """)

        conn.commit()

    finally:
        conn.close()


init_db()


# ==================================================
# 3. AUTHENTICATION
# ==================================================

def login_required(function):

    @wraps(function)
    def decorated_function(*args, **kwargs):

        if "user_id" not in session:

            if request.path.startswith("/api/") or request.path == "/analyze":

                return jsonify({
                    "status": "error",
                    "message": "Please log in to continue."
                }), 401

            return redirect(url_for("login"))

        return function(*args, **kwargs)

    return decorated_function


# ==================================================
# 4. REGISTRATION
# ==================================================

@app.route("/register", methods=["GET", "POST"])
def register():

    if "user_id" in session:
        return redirect(url_for("home"))

    if request.method == "POST":

        name = request.form.get("name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        confirm_password = request.form.get("confirm_password", "")

        if not name or not email or not password:

            flash("Please fill in all required fields.", "error")
            return render_template("register.html")

        if len(name) > 100:

            flash("Name must be under 100 characters.", "error")
            return render_template("register.html")

        if len(email) > 254 or not re.fullmatch(
            r"[^@\s]+@[^@\s]+\.[^@\s]+",
            email
        ):

            flash("Please enter a valid email address.", "error")
            return render_template("register.html")

        if len(password) < 8:

            flash("Password must contain at least 8 characters.", "error")
            return render_template("register.html")

        if password != confirm_password:

            flash("Passwords do not match.", "error")
            return render_template("register.html")

        password_hash = generate_password_hash(password)

        conn = get_db()

        try:

            conn.execute("""
                INSERT INTO users (
                    name,
                    email,
                    password_hash
                )
                VALUES (?, ?, ?)
            """, (
                name,
                email,
                password_hash
            ))

            conn.commit()

            flash(
                "Account created successfully. Please log in.",
                "success"
            )

            return redirect(url_for("login"))

        except sqlite3.IntegrityError:

            flash(
                "An account with this email already exists.",
                "error"
            )

        finally:
            conn.close()

    return render_template("register.html")


# ==================================================
# 5. LOGIN
# ==================================================

@app.route("/login", methods=["GET", "POST"])
def login():

    if "user_id" in session:
        return redirect(url_for("home"))

    if request.method == "POST":

        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        if not email or not password:

            flash("Please enter your email and password.", "error")
            return render_template("login.html")

        conn = get_db()

        try:

            user = conn.execute("""
                SELECT id, name, email, password_hash
                FROM users
                WHERE email = ?
            """, (email,)).fetchone()

        finally:
            conn.close()

        if user and check_password_hash(
            user["password_hash"],
            password
        ):

            session.clear()

            session["user_id"] = user["id"]
            session["user_name"] = user["name"]
            session["user_email"] = user["email"]

            logging.info(
                "Developer logged in: %s",
                email
            )

            return redirect(url_for("home"))

        flash("Invalid email or password.", "error")

    return render_template("login.html")


# ==================================================
# 6. LOGOUT
# ==================================================

@app.route("/logout", methods=["POST"])
@login_required
def logout():

    session.clear()

    flash(
        "You have been logged out successfully.",
        "success"
    )

    return redirect(url_for("login"))


# ==================================================
# 7. DASHBOARD
# ==================================================

@app.route("/")
@login_required
def home():

    return render_template(
        "index.html",
        developer_name=session.get("user_name"),
        developer_email=session.get("user_email")
    )


# ==================================================
# 8. HEALTH CHECK
# ==================================================

@app.route("/health")
def health():

    return jsonify({
        "status": "success",
        "message": "BriefReady Intelligence backend is running.",
        "model": MODEL_NAME
    })
# ==================================================
# 8A. USER-SPECIFIC ANALYSIS HISTORY
# ==================================================

@app.route("/api/history", methods=["GET"])
@login_required
def get_analysis_history():

    conn = get_db()

    try:
        rows = conn.execute("""
            SELECT
                id,
                project_name,
                user_request,
                analysis_json,
                created_at
            FROM analyses
            WHERE user_id = ?
            ORDER BY created_at DESC, id DESC
            LIMIT 30
        """, (session["user_id"],)).fetchall()

        history = []

        for row in rows:
            history.append({
                "id": row["id"],
                "date": row["created_at"],
                "request": row["user_request"],
                "projectName": row["project_name"],
                "analysis": json.loads(row["analysis_json"])
            })

        return jsonify({
            "status": "success",
            "history": history
        }), 200

    except Exception:
        logging.exception("Could not load user analysis history.")

        return jsonify({
            "status": "error",
            "message": "Could not load analysis history."
        }), 500

    finally:
        conn.close()

# ==================================================
# 9. HELPER FUNCTIONS
# ==================================================

def normalize_text(value):

    return re.sub(
        r"\s+",
        " ",
        str(value)
    ).strip().lower()


def clean_list(value):

    if not isinstance(value, list):
        return []

    cleaned = []
    seen = set()

    for item in value:

        if item is None:
            continue

        item = str(item).strip()

        if not item:
            continue

        key = normalize_text(item)

        if key not in seen:

            seen.add(key)
            cleaned.append(item)

    return cleaned


def clean_objects(value):

    if not isinstance(value, list):
        return []

    return [
        item for item in value
        if isinstance(item, dict)
    ]


def is_placeholder_input(text):

    patterns = [
        r"^\{user_request\}$",
        r"^\{\{user_request\}\}$",
        r"^<user_request>$",
        r"^CLIENT REQUEST HERE$",
        r"^ENTER YOUR PROJECT REQUIREMENTS HERE$",
        r"^\[PROJECT REQUIREMENTS\]$"
    ]

    return any(
        re.fullmatch(
            pattern,
            text.strip(),
            re.IGNORECASE
        )
        for pattern in patterns
    )


def verify_evidence(requirements, original_request):

    verified = []

    normalized_request = normalize_text(original_request)

    for item in requirements:

        requirement = str(
            item.get("requirement", "")
        ).strip()

        evidence = str(
            item.get("evidence", "")
        ).strip()

        normalized_evidence = normalize_text(evidence)

        is_verified = (
            bool(requirement)
            and bool(normalized_evidence)
            and normalized_evidence != "not specified"
            and normalized_evidence in normalized_request
        )

        verified.append({
            "requirement": requirement,
            "evidence": evidence,
            "verified": is_verified,
            "verification_status": (
                "Verified" if is_verified else "Unverified"
            )
        })

    return verified


def clean_recommendations(value):

    cleaned = []
    seen = set()

    if not isinstance(value, list):
        return cleaned

    allowed_priorities = {
        "high": "High",
        "medium": "Medium",
        "low": "Low"
    }

    allowed_categories = {
        "security": "Security",
        "performance": "Performance",
        "compliance": "Compliance",
        "usability": "Usability",
        "scalability": "Scalability",
        "reliability": "Reliability",
        "architecture": "Architecture",
        "data management": "Data Management",
        "integration": "Integration",
        "accessibility": "Accessibility",
        "operations": "Operations",
        "other": "Other"
    }

    for item in value:

        if not isinstance(item, dict):
            continue

        recommendation = str(
            item.get("recommendation", "")
        ).strip()

        if not recommendation:
            continue

        key = normalize_text(recommendation)

        if key in seen:
            continue

        seen.add(key)

        priority = str(
            item.get("priority", "Medium")
        ).strip().lower()

        category = str(
            item.get("category", "Other")
        ).strip().lower()

        cleaned.append({
            "recommendation": recommendation,

            "reason": str(
                item.get("reason", "")
            ).strip(),

            "priority": allowed_priorities.get(
                priority,
                "Medium"
            ),

            "category": allowed_categories.get(
                category,
                "Other"
            )
        })

    return cleaned


def clean_unclear_requirements(value):

    cleaned = []

    for item in clean_objects(value):

        requirement = str(
            item.get("item", "")
        ).strip()

        if not requirement:
            continue

        cleaned.append({
            "item": requirement,

            "reason": str(
                item.get("reason", "")
            ).strip(),

            "evidence": str(
                item.get("evidence", "Not specified")
            ).strip()
        })

    return cleaned


def clean_scope_risks(value):

    cleaned = []

    allowed_severity = {
        "high": "High",
        "medium": "Medium",
        "low": "Low"
    }

    for item in clean_objects(value):

        risk = str(
            item.get("risk", "")
        ).strip()

        if not risk:
            continue

        severity = str(
            item.get("severity", "Medium")
        ).strip().lower()

        cleaned.append({
            "risk": risk,

            "severity": allowed_severity.get(
                severity,
                "Medium"
            ),

            "reason": str(
                item.get("reason", "")
            ).strip(),

            "mitigation": str(
                item.get("mitigation", "")
            ).strip()
        })

    return cleaned


def extract_json(text):

    text = text.strip()

    text = re.sub(
        r"^```(?:json)?\s*|\s*```$",
        "",
        text,
        flags=re.IGNORECASE
    ).strip()

    start = text.find("{")
    end = text.rfind("}")

    if start == -1 or end == -1 or end < start:

        raise ValueError(
            "No JSON object found in AI response."
        )

    return json.loads(text[start:end + 1])


# ==================================================
# 10. AI ANALYSIS
# ==================================================

@app.route("/analyze", methods=["POST"])
@login_required
def analyze():

    try:

        data = request.get_json(silent=True) or {}

        user_request = str(
            data.get("request", "")
        ).strip()

        # ------------------------------------------
        # INPUT VALIDATION
        # ------------------------------------------

        if not user_request:

            return jsonify({
                "status": "error",
                "message": "Please enter project requirements."
            }), 400

        if len(user_request) < 20:

            return jsonify({
                "status": "error",
                "message": "Please provide more project details."
            }), 400

        if len(user_request) > MAX_REQUEST_LENGTH:

            return jsonify({
                "status": "error",
                "message": "Project request is too long."
            }), 400

        if is_placeholder_input(user_request):

            return jsonify({
                "status": "error",
                "message": "Please enter actual project requirements."
            }), 400

        # ------------------------------------------
        # AI PROMPT
        # ------------------------------------------

        prompt = f"""
You are BriefReady Intelligence, an expert software
requirements analyst.

Analyze the client's project request for a development team.

STRICT RULES:

- Confirmed requirements must be explicitly stated by the client.
- Evidence must be copied exactly from the client's request.
- Never invent confirmed requirements.
- Missing information must be separate from confirmed information.
- AI suggestions must appear only in recommendations.
- Do not claim that the client selected a technology unless stated.
- Do not invent budget, deadline, payment methods or integrations.
- Return valid JSON only, without Markdown.

CLIENT REQUEST:

{user_request}

Return this JSON structure:

{{
  "project_name": "Short project name",
  "project_brief": "Clear project summary",

  "confirmed_requirements": [
    {{
      "requirement": "Explicit client requirement",
      "evidence": "Exact words from client request"
    }}
  ],

  "unclear_requirements": [
    {{
      "item": "Unclear item",
      "reason": "Why clarification is needed",
      "evidence": "Relevant client wording or Not specified"
    }}
  ],

  "missing_requirements": [
    "Information not provided by client"
  ],

  "deliverables": [
    "Expected deliverable"
  ],

  "client_questions": [
    "Question to ask the client"
  ],

  "scope_risks": [
    {{
      "risk": "Potential project risk",
      "severity": "High",
      "reason": "Why this is a risk",
      "mitigation": "Suggested mitigation"
    }}
  ],

  "project_modules": [
    "Project module"
  ],

  "recommendations": [
    {{
      "recommendation": "AI suggestion, not client-confirmed",
      "reason": "Why it is useful",
      "priority": "Medium",
      "category": "Other"
    }}
  ]
}}
"""

        logging.info(
            "Starting analysis for user ID: %s",
            session["user_id"]
        )

        # ------------------------------------------
        # ADAPTION API REQUEST
        # ------------------------------------------

        api_start_time = time.monotonic()

        logging.info(
            "Sending request to Adaption API. Model: %s",
            MODEL_NAME
        )

        try:

            response = client.responses.create(
                model=MODEL_NAME,
                input=prompt
            )

            elapsed_time = round(
                time.monotonic() - api_start_time,
                2
            )

            logging.info(
                "Adaption API response received in %s seconds.",
                elapsed_time
            )

        except Exception as api_error:

            elapsed_time = round(
                time.monotonic() - api_start_time,
                2
            )

            logging.exception(
                "Adaption API request failed after %s seconds.",
                elapsed_time
            )

            return jsonify({
                "status": "error",
                "message": (
                    "AI service is temporarily unavailable. "
                    "Please try again."
                )
            }), 503

        # ------------------------------------------
        # PROCESS AI RESPONSE
        # ------------------------------------------

        raw_output = response.output_text

        if not raw_output:

            raise ValueError(
                "AI returned an empty response."
            )

        result = extract_json(raw_output)

        if not isinstance(result, dict):

            raise ValueError(
                "AI response is not a JSON object."
            )

        # ------------------------------------------
        # NORMALIZE RESPONSE FIELDS
        # ------------------------------------------

        result["project_name"] = str(
            result.get(
                "project_name",
                "Untitled Project"
            )
        ).strip() or "Untitled Project"

        result["project_brief"] = str(
            result.get(
                "project_brief",
                ""
            )
        ).strip()

        result["confirmed_requirements"] = verify_evidence(
            clean_objects(
                result.get(
                    "confirmed_requirements",
                    []
                )
            ),
            user_request
        )

        result["unclear_requirements"] = clean_unclear_requirements(
            result.get(
                "unclear_requirements",
                []
            )
        )

        result["missing_requirements"] = clean_list(
            result.get(
                "missing_requirements",
                []
            )
        )

        result["deliverables"] = clean_list(
            result.get(
                "deliverables",
                []
            )
        )

        result["client_questions"] = clean_list(
            result.get(
                "client_questions",
                []
            )
        )

        result["scope_risks"] = clean_scope_risks(
            result.get(
                "scope_risks",
                []
            )
        )

        result["project_modules"] = clean_list(
            result.get(
                "project_modules",
                []
            )
        )

        result["recommendations"] = clean_recommendations(
            result.get(
                "recommendations",
                []
            )
        )

        # ------------------------------------------
        # SAVE ANALYSIS IN DATABASE
        # ------------------------------------------

        conn = get_db()

        try:

            conn.execute("""
                INSERT INTO analyses (
                    user_id,
                    project_name,
                    user_request,
                    analysis_json
                )
                VALUES (?, ?, ?, ?)
            """, (
                session["user_id"],
                result["project_name"],
                user_request,
                json.dumps(
                    result,
                    ensure_ascii=False
                )
            ))

            conn.commit()

        finally:
            conn.close()

        logging.info(
            "Analysis completed successfully for user ID: %s",
            session["user_id"]
        )

        # ------------------------------------------
        # SUCCESS RESPONSE
        # ------------------------------------------

        return jsonify({
            "status": "success",
            "analysis": result
        }), 200

    except json.JSONDecodeError:

        logging.exception(
            "Invalid JSON received from AI."
        )

        return jsonify({
            "status": "error",
            "message": (
                "AI returned an invalid response. "
                "Please try again."
            )
        }), 502

    except Exception:

        logging.exception(
            "Analysis processing failed."
        )

        return jsonify({
            "status": "error",
            "message": (
                "Analysis failed while processing the response. "
                "Please try again."
            )
        }), 500


# ==================================================
# 11. APPLICATION START
# ==================================================

if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )
