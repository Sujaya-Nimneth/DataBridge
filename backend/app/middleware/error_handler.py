"""
Global error handling middleware for consistent API error responses.
"""

import logging
import traceback

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.network_safety import UnsafeHostError
from app.sql_utils import InvalidIdentifierError, UnsafeFilterError

logger = logging.getLogger(__name__)


def register_error_handlers(app: FastAPI):
    """Register global exception handlers on the FastAPI app."""

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        """Handle HTTP exceptions with consistent JSON format."""
        return JSONResponse(
            status_code=exc.status_code,
            headers=exc.headers,
            content={
                "error": True,
                "status_code": exc.status_code,
                "message": exc.detail,
            },
        )

    @app.exception_handler(InvalidIdentifierError)
    async def invalid_identifier_handler(request: Request, exc: InvalidIdentifierError):
        """Reject malformed SQL identifiers as a client error."""
        return JSONResponse(
            status_code=400,
            content={
                "error": True,
                "status_code": 400,
                "message": str(exc),
            },
        )

    @app.exception_handler(UnsafeFilterError)
    async def unsafe_filter_handler(request: Request, exc: UnsafeFilterError):
        """Reject unsafe filter fragments as a client error."""
        return JSONResponse(
            status_code=400,
            content={
                "error": True,
                "status_code": 400,
                "message": str(exc),
            },
        )

    @app.exception_handler(UnsafeHostError)
    async def unsafe_host_handler(request: Request, exc: UnsafeHostError):
        """Reject disallowed remote database hosts as a client error."""
        return JSONResponse(
            status_code=400,
            content={
                "error": True,
                "status_code": 400,
                "message": str(exc),
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        """Handle Pydantic validation errors."""
        errors = []
        for error in exc.errors():
            field = " → ".join(str(loc) for loc in error["loc"])
            errors.append(
                {
                    "field": field,
                    "message": error["msg"],
                    "type": error["type"],
                }
            )

        return JSONResponse(
            status_code=422,
            content={
                "error": True,
                "status_code": 422,
                "message": "Validation error",
                "details": errors,
            },
        )

    @app.exception_handler(Exception)
    async def general_exception_handler(request: Request, exc: Exception):
        """Handle unexpected exceptions."""
        logger.error(f"Unhandled exception: {exc!s}\n{traceback.format_exc()}")
        return JSONResponse(
            status_code=500,
            content={
                "error": True,
                "status_code": 500,
                "message": "An internal server error occurred",
            },
        )
