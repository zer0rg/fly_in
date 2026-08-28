from pydantic import BaseModel, Field

class Zone(BaseModel):
    name: str = Field(pattern=r"[\w]+")
    x : float
    y : float
    zone_type: Literal["normal", "blocked", "restricted", "priority"] = "normal"
    color: str | None = None
    max_drones: int = Field(default=1, ge=1)


class Connection(BaseModel):
    a: str
    b: str
    max_link_capacity: int = Field(default=1, ge=1)

class Graph(BaseModel):
    nb_drones: int = Field(ge=1)
    start: str
    end: str
    zones: dict[str, Zone]
    connections: list[Connection]

    @model_validator(mode="after")
    def check(self):
        # referencias válidas, duplicados, etc.
        pass
        # TODO