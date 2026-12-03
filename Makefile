.PHONY: check test lint format dev demo

PYTHON := $(shell if [ -x backend/.venv/bin/python ]; then echo backend/.venv/bin/python; else echo python3; fi)
RUFF := $(shell if [ -x backend/.venv/bin/ruff ]; then echo backend/.venv/bin/ruff; else echo ruff; fi)
MYPY := $(shell if [ -x backend/.venv/bin/mypy ]; then echo backend/.venv/bin/mypy; else echo mypy; fi)

check: lint test
	cd frontend && npm run theme:check && npm run build && npm run astryx -- doctor --built dist

test:
	cd backend && DEBUG=true SECRET_KEY=ci-secret-key-that-is-long-enough-123456 ENCRYPTION_KEY=eKNAOtb7BYu1WMlxkh5tdnFLeNbaF5qAVmJi5MvVg2o= $(CURDIR)/$(PYTHON) -m pytest --cov=app
	cd frontend && npm test

lint:
	cd backend && $(CURDIR)/$(RUFF) check app tests scripts && $(CURDIR)/$(RUFF) format --check app tests scripts && $(CURDIR)/$(MYPY) app
	cd frontend && npm run lint && npm run format:check

format:
	cd backend && $(CURDIR)/$(RUFF) format app tests scripts
	cd frontend && npm run format

dev:
	docker compose -f docker-compose.dev.yml up --build

demo:
	docker compose -f docker-compose.yml -f docker-compose.demo.yml up --build
