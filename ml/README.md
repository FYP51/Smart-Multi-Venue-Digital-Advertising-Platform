# ML (Semester 2)

Decision Tree and Random Forest models that forecast demographic patterns per venue
and time (FR-9.1 – FR-9.3), benchmarked against the rule-based engine's rule_match_rate.

```bash
python -m venv venv
venv\Scripts\activate
pip install scikit-learn pandas joblib matplotlib jupyter
```

- `data/` – CSV exports from PostgreSQL (not committed)
- `notebooks/` – experiments
- Trained models are saved as `.joblib` files (not committed)
