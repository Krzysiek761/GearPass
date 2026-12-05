from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from accounts import require_user, transaction
from models import Equipment


router = APIRouter(prefix="/api/loans", tags=["Wypożyczenia"])
AVAILABLE = "Dostępny"
BORROWED = "Wypożyczony"
SELECT_LOANS = (
    "SELECT id, equipment_id, equipment_name, borrowed_at, due_date, returned_at "
    "FROM gearpass_loans "
)


class LoanRequest(BaseModel):
    equipment_id: int = Field(gt=0)
    due_date: date


class Loan(BaseModel):
    id: int
    equipment_id: int
    equipment_name: str
    borrowed_at: datetime
    due_date: date
    returned_at: datetime | None


def lock_equipment(cursor, item_id):
    cursor.execute(
        "SELECT id, name, category, status, "
        "(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Warsaw')::date AS today "
        "FROM equipment WHERE id = %s FOR UPDATE",
        (item_id,),
    )
    row = cursor.fetchone()
    if row is None:
        raise HTTPException(404, "Sprzęt nie istnieje.")
    return row


def has_active_loan(cursor, item_id):
    cursor.execute(
        "SELECT id FROM gearpass_loans WHERE active_equipment_id = %s", (item_id,)
    )
    return cursor.fetchone() is not None


@router.get("/me", response_model=list[Loan])
def my_loans(response: Response, user: dict = Depends(require_user)):
    response.headers["Cache-Control"] = "private, no-store"
    with transaction() as cursor:
        cursor.execute(
            SELECT_LOANS + "WHERE user_id = %s ORDER BY borrowed_at DESC, id DESC",
            (user["id"],),
        )
        return cursor.fetchall()


@router.post("", response_model=Loan, status_code=201)
def borrow(request: LoanRequest, user: dict = Depends(require_user)):
    with transaction() as cursor:
        item = lock_equipment(cursor, request.equipment_id)
        if request.due_date < item["today"]:
            raise HTTPException(422, "Wybierz dzisiejszą lub późniejszą datę zwrotu.")
        if item["status"] != AVAILABLE or has_active_loan(cursor, item["id"]):
            raise HTTPException(409, "Sprzęt jest już niedostępny. Odśwież katalog.")
        cursor.execute(
            "INSERT INTO gearpass_loans (user_id, equipment_id, equipment_name, due_date) "
            "VALUES (%s, %s, %s, %s) "
            "RETURNING id, equipment_id, equipment_name, borrowed_at, due_date, returned_at",
            (user["id"], item["id"], item["name"], request.due_date),
        )
        loan = cursor.fetchone()
        cursor.execute(
            "UPDATE equipment SET status = %s WHERE id = %s", (BORROWED, item["id"])
        )
        return loan


@router.post("/{loan_id}/return", response_model=Loan)
def return_loan(loan_id: int, user: dict = Depends(require_user)):
    with transaction() as cursor:
        # Always lock the equipment before the loan, the same order used for
        # checkout and catalog edits. Historical returns need no equipment lock.
        cursor.execute(
            "SELECT id FROM equipment WHERE id = (SELECT active_equipment_id "
            "FROM gearpass_loans WHERE id = %s AND user_id = %s) FOR UPDATE",
            (loan_id, user["id"]),
        )
        cursor.execute(
            SELECT_LOANS + "WHERE id = %s AND user_id = %s FOR UPDATE",
            (loan_id, user["id"]),
        )
        loan = cursor.fetchone()
        if loan is None:
            raise HTTPException(404, "Nie znaleziono wypożyczenia na Twoim koncie.")
        if loan["returned_at"] is not None:
            return loan
        cursor.execute(
            "UPDATE equipment SET status = %s WHERE id = %s",
            (AVAILABLE, loan["equipment_id"]),
        )
        cursor.execute(
            "UPDATE gearpass_loans SET returned_at = clock_timestamp() WHERE id = %s "
            "RETURNING id, equipment_id, equipment_name, borrowed_at, due_date, returned_at",
            (loan_id,),
        )
        return cursor.fetchone()


def update_catalog_equipment(item_id: int, item: Equipment):
    with transaction() as cursor:
        current = lock_equipment(cursor, item_id)
        if item.status != current["status"] and has_active_loan(cursor, item_id):
            raise HTTPException(409, "Status zmieni się po zwrocie sprzętu przez użytkownika.")
        cursor.execute(
            "UPDATE equipment SET name = %s, category = %s, status = %s WHERE id = %s "
            "RETURNING id, name, category, status",
            (item.name, item.category, item.status, item_id),
        )
        return cursor.fetchone()


def delete_catalog_equipment(item_id: int):
    with transaction() as cursor:
        lock_equipment(cursor, item_id)
        if has_active_loan(cursor, item_id):
            raise HTTPException(409, "Najpierw użytkownik musi zwrócić ten sprzęt.")
        cursor.execute("DELETE FROM equipment WHERE id = %s", (item_id,))


def active_loans():
    """The calling route must verify the keeper's key before reading this list."""
    with transaction() as cursor:
        cursor.execute(
            "SELECT l.id, l.equipment_id, e.name AS equipment_name, l.borrowed_at, "
            "l.due_date, l.returned_at, u.username FROM gearpass_loans l "
            "JOIN gearpass_users u ON u.id = l.user_id "
            "JOIN equipment e ON e.id = l.active_equipment_id "
            "ORDER BY l.due_date, l.borrowed_at, l.id"
        )
        return cursor.fetchall()
