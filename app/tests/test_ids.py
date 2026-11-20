from hookbox import ids


def test_ulids_sort_by_time():
    earlier = ids.ulid(1_000)
    later = ids.ulid(2_000)
    assert len(earlier) == 26
    assert earlier < later


def test_tokens_have_at_least_128_bits():
    assert len(ids.new_token()) >= 22  # 16 random bytes, base64url
