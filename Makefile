.PHONY: install run debug clean lint lint-strict test help

PYTHON  := uv run python
FUNCS   ?= data/input/functions_definition.json
INPUT   ?= data/input/function_calling_tests.json
OUTPUT  ?= data/output/function_calling_results.json

help:
	@echo "install      install dependencies with uv"
	@echo "run          run the function calling pipeline"
	@echo "debug        run the pipeline under pdb"
	@echo "lint         flake8 + mypy"
	@echo "lint-strict  flake8 + mypy --strict"
	@echo "test         run the test suite"
	@echo "clean        remove caches and generated output"

install:
	uv sync

run:
	$(PYTHON) -m src

debug:
	$(PYTHON) -m pdb -m src

lint:
	uv run flake8 .
	uv run mypy . --warn-return-any --warn-unused-ignores \
		--ignore-missing-imports --disallow-untyped-defs \
		--check-untyped-defs

lint-strict:
	uv run flake8 .
	uv run mypy . --strict

test:
	uv run pytest -q

clean:
	rm -rf .mypy_cache .pytest_cache .ruff_cache
	find . -type d -name __pycache__ -not -path "./.venv/*" \
		-exec rm -rf {} +
	rm -rf data/output
