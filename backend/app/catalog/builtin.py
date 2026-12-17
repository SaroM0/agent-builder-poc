"""Built-in node types that are not tools: the trigger and the LLM agent."""

from app.catalog.registry import RegisteredNode, registry
from app.config import MODEL_PROVIDERS
from app.schemas import Port

FLOW_IN = Port(id="in", data_type="flow", multiple=True, label="in")  # fan-in allowed (Graph)
FLOW_OUT = Port(id="out", data_type="flow", label="out")
TOOLS_OUT = Port(id="tools", data_type="tool", multiple=True, label="tools")

TRIGGER_MANUAL = registry.add(
    RegisteredNode(
        type="trigger.manual",
        version=1,
        kind="trigger",
        name="Manual trigger",
        category="Triggers",
        icon="play_arrow",
        description="Starts the flow with text typed in the test panel",
        config_schema={
            "type": "object",
            "properties": {
                "placeholder": {
                    "type": "string",
                    "title": "Example input",
                    "default": "Search ideas about energy and tag them",
                },
            },
        },
        outputs=(FLOW_OUT,),
    )
)

AGENT_LLM = registry.add(
    RegisteredNode(
        type="agent.llm",
        version=1,
        kind="agent",
        name="LLM agent",
        category="Agents",
        icon="smart_toy",
        description="Strands agent: model + instructions + connected tools",
        config_schema={
            "type": "object",
            "required": ["instructions"],
            "properties": {
                "model": {
                    "type": "string",
                    "title": "Model",
                    "enum": ["default", *MODEL_PROVIDERS],
                    "default": "default",
                },
                "instructions": {
                    "type": "string",
                    "title": "Instructions",
                    "minLength": 1,
                    "maxLength": 8000,
                    "widget": {"formlyConfig": {"type": "textarea", "props": {"rows": 6}}},
                },
                "temperature": {
                    "type": "number",
                    "title": "Temperature",
                    "minimum": 0,
                    "maximum": 1,
                    "default": 0.2,
                },
            },
        },
        inputs=(FLOW_IN,),
        outputs=(FLOW_OUT, TOOLS_OUT),
    )
)
