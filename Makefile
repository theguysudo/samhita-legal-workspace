.PHONY: setup seed dev test check check-spawn zip

setup:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
	cd backend && cp -n .env.example .env || true
	cd frontend && npm install

seed:
	cd backend && .venv/bin/python -m app.cli seed

dev:
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000 & cd frontend && npm run dev

test:
	cd backend && .venv/bin/pytest -q

check:
	cd backend && .venv/bin/python ../scripts/run_checks.py

check-spawn:
	cd backend && .venv/bin/python ../scripts/run_checks.py --spawn

zip:
	rm -f ../vaidh-code.zip
	zip -r ../vaidh-code.zip . -x 'backend/.venv/*' 'frontend/node_modules/*' 'frontend/.next/*' 'backend/storage/*' '*.pyc' '.git/*'
