"""Model-assisted review endpoints; manual inspection remains independent."""
from app.production.semantic_review import SemanticReviewService
from app.production.semantic_review_contracts import SemanticReviewRequest


def install_semantic_review_routes(router, invoke):
    base = '/projects/{project_id}/storyboards/{storyboard_id}/semantic-reviews'

    @router.post(base, status_code=201)
    def create_review(project_id: str, storyboard_id: str, request: SemanticReviewRequest):
        return invoke(lambda store: SemanticReviewService(store).create(project_id, storyboard_id, request))

    @router.get(base)
    def list_reviews(project_id: str, storyboard_id: str):
        return invoke(lambda store: SemanticReviewService(store).list(project_id, storyboard_id))
