.PHONY: install run debug clean lint lint-strict test help

PYTHON  := uv run python
MAP     ?= maps/easy/01_linear_path.txt
ARGS    ?=

help:
	@echo "install      install dependencies with uv"
	@echo "run          simulate MAP (optional ARGS='--web --stats')"
	@echo "debug        run the simulator under pdb"
	@echo "lint         flake8 + mypy"
	@echo "lint-strict  flake8 + mypy --strict"
	@echo "test         run the test suite"
	@echo "clean        remove caches and generated output"

install:
	uv sync

run:
	$(PYTHON) -m src $(MAP) $(ARGS)

debug:
	$(PYTHON) -m pdb -m src $(MAP) $(ARGS)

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
