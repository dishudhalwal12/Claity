.PHONY: setup train backend frontend test build start

setup:
	python3.12 -m venv backend/.venv
	backend/.venv/bin/pip install -r backend/requirements.txt
	cd frontend && npm install

train:
	cd backend && .venv/bin/python -m app.ml.trainer

backend:
	cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8019 --reload

frontend:
	cd frontend && npm run dev

test:
	cd backend && .venv/bin/python -m pytest tests -q
	cd frontend && npm run test

build:
	cd frontend && npm run build

start:
	./start.sh
