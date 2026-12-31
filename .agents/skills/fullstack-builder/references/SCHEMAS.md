# Full-Stack Feature Schemas

> **Context Economy Reference**
> Loaded only when needed by `fullstack-builder`.

## 1. Feature Design Document (Phase 0)
Required for "Deep Mode" (System 2) execution.

```markdown
# Design: {FeatureName}

## 1. Architecture
- **Frontend**: [Components list]
- **State**: [Zustand/Context?]
- **API**: [Endpoints list]
- **DB**: [Schema changes?]

## 2. Data Flow
[Mermaid Diagram or Text Description]

## 3. Risk Analysis
- [ ] Auth required?
- [ ] Performance impact?
```

## 2. API Method Template (Phase 2)
Standardized pattern for `frontend/lib/api.ts` (reusing the module's authenticated `fetch` wrapper & `API_HOST`, never spoofable `X-User-ID` / `localStorage` identity headers).

```typescript
// {featureName}Api (inside frontend/lib/api.ts where `API_HOST` and auth-aware `fetch` are in scope)
export const {featureName}Api = {
  getAll: async (): Promise<{FeatureName}Response[]> => {
    const res = await fetch(`${API_HOST}/api/{feature-name}`)
    if (!res.ok) throw new Error(`Failed to fetch {featureName}: ${res.status}`)
    return res.json()
  },
  create: async (data: {FeatureName}Request): Promise<{FeatureName}Response> => {
    const res = await fetch(`${API_HOST}/api/{feature-name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    })
    if (!res.ok) throw new Error(`Failed to create {featureName}: ${res.status}`)
    return res.json()
  },
  update: async (id: string, data: Partial<{FeatureName}Request>): Promise<{FeatureName}Response> => {
    const res = await fetch(`${API_HOST}/api/{feature-name}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    })
    if (!res.ok) throw new Error(`Failed to update {featureName}: ${res.status}`)
    return res.json()
  },
  delete: async (id: string): Promise<void> => {
    const res = await fetch(`${API_HOST}/api/{feature-name}/${encodeURIComponent(id)}`, {
      method: "DELETE"
    })
    if (!res.ok) throw new Error(`Failed to delete {featureName}: ${res.status}`)
  }
}
```

## 3. Backend Router Template (Phase 3)
Standardized pattern for `backend/routers/{feature_name}.py` (JWT auth via `Depends(get_verified_user)` from `utils.deps` and Pydantic v2 `model_dump()`).

```python
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from utils.deps import get_verified_user

router = APIRouter(prefix="/api/{feature-name}", tags=["{FeatureName}"])


class {FeatureName}Request(BaseModel):
    name: str


@router.get("")
async def get_all(user_id: str = Depends(get_verified_user)):
    return []


@router.post("")
async def create(
    data: {FeatureName}Request,
    user_id: str = Depends(get_verified_user),
):
    return {"id": "new-id", "user_id": user_id, **data.model_dump()}
```
