from pydantic import BaseModel, ConfigDict, Field


class Equipment(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=120, description="Nazwa sprzętu")
    category: str = Field(min_length=1, max_length=80, description="Kategoria, np. Foto, VR")
    status: str = Field(default="Dostępny", min_length=1, max_length=80)
