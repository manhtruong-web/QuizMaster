export function buildReviewDetails(questions, singleSelections, multipleSelections) {
  const singleByQuestion = new Map(
    singleSelections
      .filter((row) => row.AnswerId != null)
      .map((row) => [Number(row.QuestionId), Number(row.AnswerId)])
  );
  const multipleByQuestion = new Map();

  for (const row of multipleSelections) {
    const questionId = Number(row.QuestionId);
    multipleByQuestion.set(questionId, [
      ...(multipleByQuestion.get(questionId) || []),
      Number(row.AnswerId)
    ]);
  }

  return questions.map((question, index) => {
    const questionId = Number(question.QuestionId);
    const selectedAnswerIds = multipleByQuestion.get(questionId)
      || (singleByQuestion.has(questionId) ? [singleByQuestion.get(questionId)] : []);
    const selectedIdSet = new Set(selectedAnswerIds);
    const answers = (question.answers || []).map((answer) => ({
      ...answer,
      Id: Number(answer.Id),
      IsCorrect: Boolean(answer.IsCorrect)
    }));
    const correctAnswers = answers.filter((answer) => answer.IsCorrect);
    const selectedAnswers = answers.filter((answer) => selectedIdSet.has(answer.Id));
    const correctIdSet = new Set(correctAnswers.map((answer) => answer.Id));
    const isCorrect = selectedAnswerIds.length > 0
      && selectedAnswerIds.length === correctIdSet.size
      && selectedAnswerIds.every((answerId) => correctIdSet.has(Number(answerId)));

    return {
      ...question,
      index: index + 1,
      answers,
      selectedAnswerIds,
      selectedAnswers,
      selectedAnswerId: selectedAnswerIds[0] || null,
      selectedAnswer: selectedAnswers[0] || null,
      correctAnswers,
      isCorrect,
      isBlank: selectedAnswerIds.length === 0
    };
  });
}
