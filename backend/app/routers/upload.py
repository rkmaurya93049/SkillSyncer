from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from ..security import rate_limit, validate_upload_size
from ..services.jd_structuring import jd_structuring
from ..services.parsing import extract_text

router = APIRouter(prefix="/upload", tags=["upload"])


@router.post("/jd", dependencies=[Depends(rate_limit)])
async def upload_jd(file: UploadFile = File(...)):
    content = await file.read()
    validate_upload_size(content, "Job description")
    result = extract_text(file.filename or "jd.txt", content)

    if result.get("filetype") == "unsupported":
        raise HTTPException(
            status_code=415,
            detail=result.get("error") or "Unsupported file type.",
        )
    if not result.get("raw_text"):
        raise HTTPException(status_code=400, detail="Unable to extract readable text from file.")

    structured = jd_structuring(result["raw_text"], result["sections"])

    return {
        "filename": file.filename,
        "title": structured["title"],
        "must_have_skills": structured["must_have"],
        "nice_to_have_skills": structured["nice_to_have"],
        "years_required": structured["years_required"],
        "degrees": structured["degrees"],
        "chars": len(result["raw_text"]),
        "sample": result["raw_text"][:600],
    }
