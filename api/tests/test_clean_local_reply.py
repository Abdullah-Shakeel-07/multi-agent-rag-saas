from app.services.rag.streaming import clean_local_reply


def test_final_answer_is_extracted():
    text = "{{Knowledge Base: x}} {{Translation: y}} {{Final Answer: We open at 9. Merci!}}"
    assert clean_local_reply(text) == "We open at 9. Merci!"


def test_labeled_blocks_removed_and_plain_text_kept():
    assert clean_local_reply("{{Note: internal}} Hello there.") == "Hello there."
    assert clean_local_reply("We are open {{Start Time}} daily.") == "We are open {{Start Time}} daily."
